import type { Snapshot } from '../lab/records'
export type Scope = { scenario: string; run: string; reference: string }
type Terms = {
  side: string
  quantity: number
  instrument: string
  kind: string
}
export type Entry = {
  id: number
  reference: string
  terms: Partial<Terms>
  outcome: string
  order_id: number | null
  received_at: string
  attempt: string | null
}
export type Evidence = Omit<Snapshot, 'events' | 'orders'> & {
  orders: (Snapshot['orders'][number] & {
    run_id: string
    account: string
    instrument: string
    kind: string
  })[]
  scenario: string
  requests: Entry[]
  held_request: number | null
  hold_started: string | null
  events: (Snapshot['events'][number] & { seq: number })[]
}
type Attempt = {
  id: string
  retry: boolean
  start: number
  ticket: Terms & { reference: string }
  abort?: number
  seen?: number
  held?: number
  order?: number
  status?: number
  response?: number
  receipt?: number
  result?: string
}
type Lookup = { label: string; ids: number[]; at: string; count: number }
type Journal = { run: string; attempts: Attempt[]; lookups: Lookup[] }
const key = 'exercise.observations'
export function journal(c: Scope): Journal {
  const j = JSON.parse(sessionStorage.getItem(key) || 'null')
  return j?.run === c.run ? j : { run: c.run, attempts: [], lookups: [] }
}
function store(j: Journal) {
  sessionStorage.setItem(key, JSON.stringify(j))
}
export function recordLookup(c: Scope, label: string, ids: number[]) {
  const j = journal(c)
  j.lookups.push({
    label,
    ids,
    at: new Date().toISOString(),
    count: j.attempts.length,
  })
  store(j)
}
export function recordReceipt(c: Scope, request: string, order: number) {
  const j = journal(c)
  const a = j.attempts.find((x) => x.result === request)
  if (a) {
    a.receipt = order
    store(j)
  }
}
export function begin(
  c: Scope,
  ticket: Attempt['ticket'],
  retry: boolean,
  read: (signal: AbortSignal) => Promise<Evidence>,
) {
  const j = journal(c)
  const a: Attempt = {
    ticket,
    retry,
    id: crypto.randomUUID(),
    start: performance.now(),
  }
  j.attempts.push(a)
  const signal = AbortSignal.timeout(retry ? 8000 : 3000)
  let done = false
  const elapsed = () => performance.now() - a.start
  signal.addEventListener(
    'abort',
    () => {
      if (!done && signal.reason?.name === 'TimeoutError') {
        a.abort = elapsed()
        store(j)
      }
    },
    { once: true },
  )
  async function poll() {
    if (done || signal.aborted) return
    try {
      const d = await read(signal)
      const seen = elapsed()
      if (done || signal.aborted) return
      const q = d.requests.find(
        (x) =>
          x.id === d.held_request &&
          x.attempt === a.id &&
          x.outcome === 'Created' &&
          x.reference === ticket.reference,
      )
      if (
        q &&
        d.hold_started &&
        q.order_id &&
        d.orders.some((o) => o.id === q.order_id && o.reference === q.reference)
      ) {
        a.seen = seen
        a.held = q.id
        a.order = q.order_id
        store(j)
        return
      }
    } catch {
      /* An unavailable independent read leaves timing unverified. */
    }
    if (!done && !signal.aborted) setTimeout(poll, 150)
  }
  store(j)
  if (!retry) setTimeout(poll, 100)
  return {
    signal,
    id: a.id,
    respond(status: number) {
      a.status = status
      a.response = elapsed()
      store(j)
    },
    finish(request?: string) {
      done = true
      a.result = request
      store(j)
    },
  }
}
