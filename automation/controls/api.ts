import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  createExercise,
  type Ticket,
  type Mode,
  type Row,
} from '../api/orders.client'
import { readLedger, type Ledger } from '../database/order-evidence'

export const ticket = (reference = 'A17'): Ticket => ({
  reference,
  side: 'Buy',
  quantity: 100,
  instrument: 'SIM-A',
  kind: 'Market',
})
type ResponseData = {
  order?: Row
  orders?: Row[]
  reference?: string
  requestId?: string
  replayed?: boolean
  error?: string
}
export async function session(
  mode: Mode = 'corrected',
  account: 'A' | 'B' = 'A',
) {
  const { conn, path, snapshot } = await createExercise(mode, account)
  const run = conn.run
  const ledger = () => readLedger(mode, run, account)
  async function request(
    route: string,
    body?: object,
    signal = AbortSignal.timeout(6000),
    target = run,
  ) {
    const attempt = randomUUID()
    const r = await fetch(
      'http://127.0.0.1:4194' + path.replace(run, target) + route,
      {
        method: body ? 'POST' : 'GET',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Demo-Session': conn.token,
          'X-Attempt-Id': attempt,
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    )
    const data: ResponseData = await r.json()
    return { status: r.status, attempt, data }
  }
  async function draft() {
    const r = await request('drafts', {})
    assert.equal(r.status, 201)
    assert.equal(r.data.reference, account + '18')
    return ticket(account + '18')
  }
  const submit = (t: Ticket, signal?: AbortSignal) =>
    request('orders', t, signal)
  async function verify(orders: number, fills: number, net: number, open = 0) {
    const [sql, api] = await Promise.all([ledger(), snapshot()])
    totals(sql, orders, fills, net, open)
    assert.deepEqual(
      api.orders.map((o) => o.id).sort(),
      sql.orders.map((o) => o.id).sort(),
    )
    assert.deepEqual(api.position, {
      net: String(net),
      gross: String(sql.fills.reduce((n, f) => n + f.quantity, 0)),
      open: String(open),
    })
    return sql
  }
  return { conn, snapshot, run, request, draft, submit, ledger, verify }
}
export function totals(
  sql: Ledger,
  orders: number,
  fills: number,
  net: number,
  open: number,
) {
  assert.equal(sql.orders.length, orders)
  assert.equal(new Set(sql.orders.map((o) => o.id)).size, orders)
  assert.equal(sql.fills.length, fills)
  assert.equal(new Set(sql.fills.map((f) => f.id)).size, fills)
  assert(sql.fills.every((f) => sql.orders.some((o) => o.id === f.order_id)))
  let signed = 0,
    outstanding = 0
  for (const o of sql.orders) {
    const sum = sql.fills
      .filter((f) => f.order_id === o.id)
      .reduce((n, f) => n + f.quantity, 0)
    assert.equal(sum, o.filled)
    assert.equal(o.quantity - sum - o.cancelled, o.outstanding)
    signed += o.side === 'Buy' ? sum : -sum
    outstanding += o.quantity - sum - o.cancelled
  }
  assert.deepEqual([signed, sql.net, outstanding], [net, net, open])
}

export async function reproduce(mode: Mode) {
  const s = await session(mode)
  const start = await s.verify(0, 0, 0)
  const t = ticket()
  const began = performance.now()
  const signal = AbortSignal.timeout(3000)
  let abort: number | undefined
  signal.addEventListener(
    'abort',
    () => {
      abort = performance.now() - began
    },
    { once: true },
  )
  const pending = s.submit(t, signal).then(
    (r) => String(r.status),
    (e: Error) => e.name,
  )
  let before: Ledger | undefined
  let observed = 0
  while (!signal.aborted) {
    const d = await s.ledger()
    if (d.holdStarted && d.held === d.requests[0]?.id) {
      before = d
      observed = performance.now() - began
      break
    }
  }
  const first = await pending
  assert(
    first === 'TimeoutError' &&
      abort !== undefined &&
      before &&
      observed < 3000 &&
      observed < abort,
    'INCONCLUSIVE: no linked SQL observation before the deadline and abort',
  )
  totals(before, 1, 1, 100, 0)
  assert.equal(before.requests.length, 1)
  assert.equal(before.requests[0].order_id, before.orders[0].id)
  const retry = await s.submit(t)
  const replay = mode === 'corrected',
    double = mode === 'defect'
  const after = await s.verify(
    replay ? 1 : 2,
    double ? 2 : 1,
    double ? 200 : 100,
    mode === 'hidden' ? 100 : 0,
  )
  const [a, b] = after.requests
  assert.equal(after.requests.length, 2)
  assert.deepEqual(a, before.requests[0])
  assert.notEqual(a.id, b.id)
  assert.equal(b.attempt, retry.attempt)
  assert.equal(retry.data.requestId, 'R-' + b.id)
  assert.equal(b.order_id, retry.data.order?.id)
  assert.equal(retry.status, replay ? 200 : 201)
  assert.equal(b.outcome, replay ? 'Replayed' : 'Created')
  assert.equal(a.order_id === b.order_id, replay)
  for (const q of [a, b])
    assert.deepEqual({ reference: q.reference, ...q.terms }, t)
  const lookup = await s.request('orders?reference=A17')
  assert.deepEqual(
    lookup.data.orders?.map((o) => o.id),
    after.orders.map((o) => o.id),
  )
  assert.deepEqual(await s.ledger(), after)
  return {
    s,
    record: {
      start,
      first,
      observed,
      abort,
      before,
      retry,
      after,
      lookupIds: lookup.data.orders?.map((o) => o.id),
    },
  }
}
