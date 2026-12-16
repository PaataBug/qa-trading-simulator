// Executed only inside the test project's desk container, through stdin.
import assert from 'node:assert/strict'
import { pool, scoped, accept, applyFill, Problem, type Scope } from './store'
const address = 'http://127.0.0.1:4188/api/'
type Session = Scope & { token: string }
const report: Record<string, unknown> = {}
async function api(
  s: Session | null,
  path: string,
  body?: object | string,
  status = 200,
) {
  const res = await fetch(address + (s ? 'runs/' + s.run + '/' : '') + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(s ? { 'X-Demo-Session': s.token } : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const result = await res.json()
  assert.equal(
    res.status,
    status,
    path +
      ' expected ' +
      status +
      ' received ' +
      res.status +
      ' ' +
      (result.error ?? ''),
  )
  return result
}
async function clean(account: 'A' | 'B'): Promise<Session> {
  const s: Session = await api(null, 'demo/sessions', { account }, 201)
  return { ...s, ...(await api(s, 'reset', {}, 201)) }
}
const buy = (reference: string, quantity = 100, side = 'Buy') => ({
  reference,
  quantity,
  side,
  instrument: 'SIM-A',
  kind: 'Market',
})
const ref = async (s: Session) =>
  (await api(s, 'drafts', {}, 201)).reference as string
const send = (
  s: Session,
  reference: string,
  quantity = 100,
  side = 'Buy',
  status = 201,
) => api(s, 'orders', buy(reference, quantity, side), status)
async function check(
  s: Session,
  orders: number,
  fills: number,
  net: number,
  open = 0,
) {
  // Independent read, derived from individual executions rather than stored totals.
  const { rows } = await pool.query(
    `
 SELECT o.id,o.side,o.quantity,o.filled,o.outstanding,o.state,o.reference,
 count(x.id)::int AS executions,coalesce(sum(x.quantity),0)::int AS sum
 FROM orders o LEFT JOIN executions x ON o.id=x.order_id AND o.run_id=x.run_id
 WHERE o.run_id=$1 AND o.account=$2 GROUP BY o.id ORDER BY o.id`,
    [s.run, s.account],
  )
  assert.equal(rows.length, orders)
  let total = 0,
    gross = 0,
    unfilled = 0,
    count = 0
  for (const r of rows) {
    assert.equal(r.sum, r.filled)
    assert.equal(r.sum + r.outstanding, r.quantity)
    total += r.side === 'Buy' ? r.sum : -r.sum
    gross += r.sum
    unfilled += r.outstanding
    count += r.executions
  }
  assert.deepEqual([count, total, unfilled], [fills, net, open])
  const stored = (
    await pool.query('SELECT net FROM positions WHERE run_id=$1', [s.run])
  ).rows[0]
  assert.equal(Number(stored.net), total)
  const snap = await api(s, 'snapshot')
  assert.deepEqual(snap.position, {
    net: String(net),
    gross: String(gross),
    open: String(open),
  })
  assert.equal(snap.orders.length, orders)
  assert.equal(snap.executions.length, fills)
  const requests = (
    await pool.query(
      'SELECT id,reference,outcome,order_id FROM requests WHERE run_id=$1 ORDER BY id',
      [s.run],
    )
  ).rows
  assert.equal(snap.revision, snap.events.length)
  return { orders: rows, requests, position: snap.position }
}
async function run() {
  assert.equal(process.env.ORDER_LAB_MODE, 'test')
  for (const pass of [1, 2]) {
    const s = await clean('A')
    const a = await ref(s)
    assert.equal(a, 'A17')
    const first = await send(s, a)
    await check(s, 1, 1, 100)
    const again = await send(s, a, 100, 'Buy', 200)
    assert.equal(again.replayed, true)
    assert.equal(first.order.id, again.order.id)
    assert.notEqual(first.requestId, again.requestId)
    const sample = await check(s, 1, 1, 100)
    assert.deepEqual(
      sample.requests.map((r) => r.outcome),
      ['Created', 'Replayed'],
    )
    report['retry' + pass] = sample
    const look = await api(s, 'orders?reference=' + a)
    assert.equal(look.orders[0].id, first.order.id)
    assert.deepEqual(await check(s, 1, 1, 100), sample)
    await send(s, a, 200, 'Buy', 409)
    await send(s, a, 100, 'Sell', 409)
    await check(s, 1, 1, 100)
    const b = await ref(s)
    assert.equal(b, 'A18')
    await send(s, b)
    await check(s, 2, 2, 200)
    await send(s, await ref(s), 40, 'Sell')
    report['legitimate' + pass] = await check(s, 3, 3, 160)
    await send(s, await ref(s), 160, 'Sell')
    await check(s, 4, 4, 0)
    await send(s, await ref(s), 10, 'Sell')
    await check(s, 5, 5, -10)

    const concurrent = await clean('A')
    const key = await ref(concurrent)
    // Synchronize the start of two independent HTTP requests. Either can win.
    const race = await Promise.all(
      [1, 2].map(async () => {
        const r = await fetch(address + 'runs/' + concurrent.run + '/orders', {
          method: 'POST',
          headers: {
            'X-Demo-Session': concurrent.token,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(buy(key)),
        })
        return { status: r.status, result: await r.json() }
      }),
    )
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 201])
    assert.equal(race[0].result.order.id, race[1].result.order.id)
    const compared = await check(concurrent, 1, 1, 100)
    assert.equal(compared.requests.length, 2)
    report['concurrent' + pass] = compared

    const separate = await clean('A')
    const refs = await Promise.all([ref(separate), ref(separate)])
    assert.notEqual(refs[0], refs[1])
    await Promise.all(refs.map((x) => send(separate, x)))
    await check(separate, 2, 2, 200)
  }
  const s = await clean('A')
  const key = await ref(s)
  for (const quantity of [0, -1, 0.1, 10000, '100', null]) {
    await api(s, 'orders', { ...buy(key), quantity }, 422)
  }
  for (const change of [
    { side: 'Other' },
    { kind: 'Limit' },
    { instrument: 'SIM-B' },
    { account: 'B' },
    { reference: 'A900' },
  ]) {
    await api(s, 'orders', { ...buy(key), ...change }, 422)
  }
  await api(s, 'orders', '{', 400)
  await check(s, 0, 0, 0)
  const pending = await scoped(s, true, (db) =>
    accept(db, s, buy(key), 'pending'),
  )
  const id = pending.data.order.id
  const step = (fill: string, n: number) =>
    scoped(s, true, (db) => applyFill(db, s, fill, id, n))
  const stages = [await check(s, 1, 0, 0, 100)]
  await step('X1', 40)
  stages.push(await check(s, 1, 1, 40, 60))
  const replay = await send(s, key, 100, 'Buy', 200)
  assert.equal(replay.order.state, 'Partially filled')
  stages.push(await check(s, 1, 1, 40, 60))
  await assert.rejects(
    step('excess', 61),
    (e) => e instanceof Problem && e.status === 422,
  )
  await assert.rejects(
    step('X1', 10),
    (e) => e instanceof Problem && e.status === 409,
  )
  const repeated = await Promise.all([step('X2', 60), step('X2', 60)])
  assert.deepEqual(repeated.sort(), [false, true])
  stages.push(await check(s, 1, 2, 100))
  assert.equal(await step('X2', 60), false)
  stages.push(await check(s, 1, 2, 100))
  report.staged = stages
  const b = await clean('B')
  // Reuse the opaque A17 label in a different account. The account controls access.
  await scoped(b, true, (db) =>
    db.query('INSERT INTO drafts(run_id,reference) VALUES($1,$2)', [
      b.run,
      key,
    ]),
  )
  await send(b, key, 35, 'Sell')
  await check(b, 1, 1, -35)
  await api({ ...s, run: b.run }, 'snapshot', undefined, 404)
  await api({ ...b, run: s.run }, 'orders?reference=' + key, undefined, 404)
  await api({ ...b, run: s.run }, 'orders', buy(key), 404)
  const newA = await clean('A')
  await api(s, 'orders', buy(key), 409)
  await api(s, 'reset', {}, 409)
  await assert.rejects(
    step('stale', 1),
    (e) => e instanceof Problem && e.status === 409,
  )
  await check(newA, 0, 0, 0)
  await check(b, 1, 1, -35)
  assert.equal(
    (await pool.query('SELECT count(*) FROM orders WHERE run_id=$1', [s.run]))
      .rows[0].count,
    '1',
  )

  const failing = buy(await ref(newA))
  await assert.rejects(
    scoped(newA, true, async (db) => {
      await accept(db, newA, failing)
      // Deliberately violate the quantity constraint in this test transaction.
      await db.query('UPDATE orders SET filled=quantity+1 WHERE run_id=$1', [
        newA.run,
      ])
    }),
    (e) => (e as { code: string }).code === '23514',
  )
  const after = await check(newA, 0, 0, 0)
  assert.equal(after.requests.length, 0)
  assert.equal((await api(newA, 'snapshot')).events.length, 0)
  report.rollback = after
  report.controls = [
    'conflicts',
    'invalid orders',
    'status lookup',
    'sell and flatten',
    'two simultaneous distinct references',
    'fill replay',
    'excess fill',
    'cross-account isolation',
    'stale reset and delayed fill',
    'transaction rollback',
  ]
  await clean('A')
  await clean('B')
  console.log(JSON.stringify(report))
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => pool.end())
