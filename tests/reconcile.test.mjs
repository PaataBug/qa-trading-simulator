import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcile } from '../src/exercise/reconcile.ts'
function fixture() {
  const scope = { run: 'one', reference: 'A17', scenario: 'unlabelled' }
  const terms = {
    side: 'Buy',
    quantity: 100,
    instrument: 'SIM-A',
    kind: 'Market',
  }
  const ticket = { ...terms, reference: 'A17' }
  const order = {
    ...ticket,
    id: 301,
    account: 'A',
    run_id: scope.run,
    filled: 100,
    outstanding: 0,
    state: 'Filled',
  }
  const q = { reference: 'A17', terms, order_id: 301 }
  const d = {
    ...scope,
    account: 'A',
    hold_started: '2026-12-16T12:00:00Z',
    held_request: 101,
    orders: [order],
    executions: [{ id: 'F1', order_id: 301, side: 'Buy', quantity: 100 }],
    requests: [
      { ...q, id: 101, attempt: 'a', outcome: 'Created' },
      { ...q, id: 102, attempt: 'b', outcome: 'Replayed' },
    ],
    position: { gross: '100', net: '100', open: '0' },
  }
  const j = {
    run: scope.run,
    lookups: [],
    attempts: [
      {
        ticket,
        id: 'a',
        retry: false,
        start: 50,
        abort: 3001,
        seen: 220,
        held: 101,
        order: 301,
      },
      {
        ticket,
        id: 'b',
        retry: true,
        start: 4000,
        response: 25,
        status: 200,
        result: 'R-102',
        receipt: 301,
      },
    ],
  }
  return {
    d,
    j,
    scope,
    check: (fresh = true, awaiting = false) =>
      reconcile(d, j, scope, fresh, awaiting),
  }
}
const pass = 'Retry case passed',
  hold = 'Hold release'
test('40 and 60 are two executions for one order, repeated rows count once', () => {
  const { d, check } = fixture()
  const f = d.executions[0]
  d.executions = [
    { ...f, quantity: 40 },
    { ...f, id: 'F2', quantity: 60 },
    { ...f, quantity: 40 },
  ]
  d.orders.push({ ...d.orders[0] })
  const r = check()
  assert.equal(r.verdict, pass)
  assert.equal(r.rows.length, 1)
  assert.equal(r.rows[0].executions.length, 2)
  assert.equal(r.open, 0)
})
test('A18 sell is separate from A17 and reduces account net', () => {
  const { d, check } = fixture()
  d.orders.push({ ...d.orders[0], reference: 'A18', side: 'Sell', id: 302 })
  d.executions.push({ id: 'F2', order_id: 302, side: 'Sell', quantity: 100 })
  d.position = { gross: '200', net: '0', open: '0' }
  const r = check()
  assert.equal(r.verdict, pass)
  assert.equal(r.net, 0)
  assert.equal(r.contribution, 100)
  assert.equal(r.rows.length, 2)
})
test('changed terms are a conflict, not a duplicate', () => {
  const { d, check } = fixture()
  d.requests[1].terms = { ...d.requests[1].terms, quantity: 101 }
  d.requests[1].outcome = 'Conflict'
  assert.equal(check().verdict, 'Inconclusive')
  assert.match(check().reason, /terms changed/)
})
test('status and awaiting paths do not pass retry', () => {
  const { d, j, check } = fixture()
  d.requests.pop()
  j.attempts.pop()
  assert.equal(check(true, true).verdict, 'Awaiting recovery')
  j.lookups.push({ ids: [301] })
  assert.equal(check().verdict, 'Recovered')
})
for (const [name, change] of Object.entries({
  'missing receipt': ({ j }) => delete j.attempts[1].receipt,
  'late read': ({ j }) => (j.attempts[0].seen = 3000),
  'missing timeout': ({ j }) => delete j.attempts[0].abort,
  'wrong hold': ({ d }) => (d.held_request = 102),
  'missing retry': ({ d }) => d.requests.pop(),
  'missing position': ({ d }) => delete d.position,
  'foreign account': ({ d }) => (d.orders[0].account = 'B'),
  'foreign run': ({ d }) => (d.orders[0].run_id = 'another'),
  'unlinked attempt': ({ d }) => (d.requests[1].attempt = null),
  'early retry': ({ j }) => (j.attempts[1].start = 100),
  'extra receipt': ({ j }) => (j.attempts[0].receipt = 301),
  'missing transaction': ({ d }) => (d.orders = []),
  'wrong order': ({ d }) => (d.requests[1].order_id = 302),
})) {
  test(name + ' blocks a pass', () => {
    const f = fixture()
    change(f)
    assert.equal(f.check().verdict, 'Inconclusive')
  })
}
for (const [name, change] of Object.entries({
  'net mismatch': (d) => (d.position.net = '200'),
  'open mismatch': (d) => (d.position.open = '1'),
  'gross mismatch': (d) => (d.position.gross = '101'),
  overfill: (d) => (d.executions[0].quantity = 101),
  'conflicting fill': (d) =>
    d.executions.push({ ...d.executions[0], quantity: 4 }),
  'wrong status': (d) => (d.orders[0].state = 'Accepted'),
  'stored order mismatch': (d) => (d.orders[0].filled = 99),
})) {
  test(name + ' independently holds release', () => {
    const { d, check } = fixture()
    change(d)
    assert.equal(check().verdict, hold)
    assert(check().errors.length)
  })
}
test('pending duplicate survives missing timing and a misleading scenario name', () => {
  const { d, j, scope, check } = fixture()
  scope.scenario = d.scenario = 'corrected'
  d.orders.push({
    ...d.orders[0],
    id: 302,
    filled: 0,
    outstanding: 100,
    state: 'Accepted',
  })
  d.requests[1].order_id = 302
  d.requests[1].outcome = 'Created'
  d.position.open = '100'
  delete j.attempts[0].seen
  const r = check()
  assert.equal(r.verdict, hold)
  assert.equal(r.net, 100)
  assert.equal(r.open, 100)
  assert.match(r.reason, /unverified/)
})

test('stale snapshot and missing timing block a positive verdict', () => {
  const { check, j } = fixture()
  assert.equal(check(false).verdict, 'Inconclusive')
  delete j.attempts[0].seen
  assert.equal(check().verdict, 'Inconclusive')
})
