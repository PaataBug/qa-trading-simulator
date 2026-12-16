import { expect } from 'playwright/test'
import type { Observation } from '../pages/trading-desk'
import type { Ledger } from '../database/order-evidence'
import type { Evidence } from '../fixtures/trading.fixture'

export function timing(log: Observation) {
  const first = log.calls[0]
  const observedMs =
    first && log.observed != null ? log.observed - first.start : null
  const timeoutMs = first?.abort != null ? first.abort - first.start : null
  const valid = !!(
    log.before &&
    first?.reason === 'TimeoutError' &&
    (first.error === 'TimeoutError' || first.error === 'AbortError') &&
    first.status === undefined &&
    observedMs !== null &&
    timeoutMs !== null &&
    observedMs >= 0 &&
    observedMs < 3000 &&
    observedMs < timeoutMs
  )
  return { observedMs, timeoutMs, valid }
}
export function orderFacts(d: Ledger) {
  const ids = [
    ...new Set(d.orders.filter((o) => o.reference === 'A17').map((o) => o.id)),
  ]
  const fills = d.fills.filter((f) => ids.includes(f.order_id))
  const filled = fills.reduce((n, f) => n + f.quantity, 0)
  const requested = ids.reduce(
    (n, id) => n + d.orders.find((o) => o.id === id)!.quantity,
    0,
  )
  return {
    ids,
    filled,
    open:
      requested -
      filled -
      d.orders
        .filter((o) => ids.includes(o.id))
        .reduce((sum, o) => sum + o.cancelled, 0),
  }
}
export function verifyRetry(e: Evidence) {
  const { browser, after, api } = e
  expect(
    e.timing.valid,
    'INCONCLUSIVE: independent SQL read must precede the deadline and browser timeout',
  ).toBe(true)
  const before = browser.before!
  const terms = {
    side: 'Buy',
    instrument: 'SIM-A',
    quantity: 100,
    kind: 'Market',
  }
  const ticket = { ...terms, reference: 'A17' }
  expect(browser.calls.map((c) => c.ticket)).toEqual([ticket, ticket])
  const [first, retry] = browser.calls
  expect(retry.start).toBeGreaterThan(first.abort!)
  expect(first.id).toBeTruthy()
  expect(retry.id).toBeTruthy()
  expect(first.id).not.toBe(retry.id)
  expect(before.requests).toHaveLength(1)
  expect(before.orders).toHaveLength(1)
  expect(before.requests[0]).toMatchObject({
    id: before.held,
    attempt: first.id,
    order_id: before.orders[0].id,
    outcome: 'Created',
  })
  expect(before.holdStarted).toBeTruthy()
  expect(before.orders[0]).toMatchObject(ticket)
  expect(before.fills).toMatchObject([
    { order_id: before.orders[0].id, quantity: 100 },
  ])
  expect(before.net).toBe(100)
  expect(after.requests).toHaveLength(2)
  expect(after.requests[0]).toEqual(before.requests[0])
  expect(after.holdStarted).toBe(before.holdStarted)
  const [a, b] = after.requests
  expect(a.id).not.toBe(b.id)
  expect(after.requests.map((q) => q.attempt)).toEqual([first.id, retry.id])
  for (const q of after.requests) {
    expect(q.terms).toEqual(terms)
    expect(q.reference).toBe(ticket.reference)
    expect(after.orders.find((o) => o.id === q.order_id)).toMatchObject(ticket)
  }
  expect([200, 201]).toContain(retry.status)
  expect(e.receipts).toHaveLength(1)
  expect(e.receipts[0].split(' ')[0]).toBe('R-' + b.id)
  expect(e.message).toContain('Order O-' + b.order_id + ' ·')
  expect(api.orders.map((o) => o.id).sort()).toEqual(
    after.orders.map((o) => o.id).sort(),
  )
}
