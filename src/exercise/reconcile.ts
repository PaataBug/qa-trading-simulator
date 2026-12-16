import type { Evidence, Entry, Scope, journal } from './observations'
type Terms = Entry['terms']
const fields = ['instrument', 'kind', 'side', 'quantity'] as const
const equal = (a: Terms, b: Terms) =>
  fields.every((k) => a[k] != null && a[k] === b[k])
const signed = (n: number) => (n > 0 ? '+' + n : String(n))
const integer = (v: unknown) => Number.isSafeInteger(v)
type Order = Evidence['orders'][number]
type Fill = Evidence['executions'][number]
export function reconcile(
  d: Evidence,
  j: ReturnType<typeof journal>,
  scope: Scope,
  fresh: boolean,
  awaiting: boolean,
) {
  const ref = scope.reference
  const gaps = new Set<string>()
  const errors = new Set<string>()
  const scoped =
    d.run === scope.run &&
    d.scenario === scope.scenario &&
    d.account === 'A' &&
    j.run === d.run
  if (!fresh || !scoped) gaps.add('Refresh the evidence for this run.')
  // Count orders before joining executions. Both identifiers are local to the run.
  const orders = new Map<number, Order>()
  for (const o of d.orders) {
    if (o.run_id !== scope.run || o.account !== d.account || !integer(o.id)) {
      gaps.add('Check the account and run for each order.')
      continue
    }
    const prev = orders.get(o.id)
    if (
      prev &&
      (!equal(prev, o) ||
        prev.reference !== o.reference ||
        prev.filled !== o.filled ||
        prev.outstanding !== o.outstanding)
    )
      errors.add('Conflicting records for O-' + o.id + '.')
    else orders.set(o.id, o)
  }
  const fills = new Map<string, Fill>()
  for (const f of d.executions) {
    const prior = fills.get(f.id)
    if (!f.id || !integer(f.quantity) || f.quantity < 1) {
      gaps.add('Check the execution IDs and quantities.')
      continue
    }
    if (
      prior &&
      (prior.order_id !== f.order_id ||
        prior.quantity !== f.quantity ||
        prior.side !== f.side)
    ) {
      errors.add('Conflicting records for ' + f.id + '.')
      continue
    }
    const parent = orders.get(f.order_id)
    if (!parent) {
      gaps.add('Find the parent order for ' + f.id + '.')
      continue
    }
    if (parent.side !== f.side)
      errors.add(f.id + ' has a different side from its order.')
    fills.set(f.id, f)
  }
  const rows = [...orders.values()]
    .sort((a, b) => a.id - b.id)
    .map((o) => {
      const executions = [...fills.values()].filter((f) => f.order_id === o.id)
      const filled = executions.reduce((n, f) => n + f.quantity, 0)
      const open = o.quantity - filled - (o.cancelled ?? 0)
      const net = o.side === 'Buy' ? filled : -filled
      const label = 'O-' + o.id
      if (
        !integer(o.quantity) ||
        o.quantity <= 0 ||
        !['Buy', 'Sell'].includes(o.side) ||
        !o.instrument ||
        !o.kind
      )
        gaps.add('Verify the terms of ' + label + '.')
      if (open < 0) errors.add(label + ' is overfilled by ' + -open + ' units.')
      if (!integer(o.filled) || !integer(o.outstanding))
        gaps.add('Check the stored totals for ' + label + '.')
      else if (o.filled !== filled || o.outstanding !== open)
        errors.add(
          label +
            ' shows ' +
            o.filled +
            ' filled and ' +
            o.outstanding +
            ' open. Executions imply ' +
            filled +
            ' filled and ' +
            open +
            ' open.',
        )
      const state =
        filled === 0 ? 'Accepted' : open === 0 ? 'Filled' : 'Partially filled'
      if (!o.state) gaps.add('Check the stored status for ' + label + '.')
      else if (o.state !== state)
        errors.add(
          label +
            ' has status ' +
            o.state +
            ' but the executions imply ' +
            state +
            '.',
        )
      return { o, executions, filled, open, net }
    })
  const target = rows.filter((r) => r.o.reference === ref)
  const total = (key: 'filled' | 'open' | 'net', items = rows) =>
    items.reduce((n, r) => n + r[key], 0)
  const net = total('net'),
    open = total('open'),
    filled = total('filled'),
    contribution = total('net', target)
  const completeLedger = !gaps.size || (scoped && !fresh && gaps.size === 1)
  const stored = (value: string) =>
    value != null && /^-?\d+$/.test(value) && integer(Number(value))
  for (const [key, n] of [
    ['net', net],
    ['gross', filled],
    ['open', open],
  ] as const) {
    const value = d.position?.[key]
    if (!stored(value)) gaps.add('Verify the stored ' + key + ' total.')
    else if (n !== Number(value) && completeLedger)
      errors.add(
        'Stored ' +
          key +
          ' is ' +
          value +
          '. The independent sum is ' +
          n +
          '.',
      )
  }
  const requests = d.requests.filter((q) => q.reference === ref)
  const [first, again] = j.attempts
  const original = requests.find((q) => first && q.attempt === first.id)
  const retry = requests.find((q) => again && q.attempt === again.id)
  const initial = target.find((r) => r.o.id === original?.order_id)
  const verified = !!(
    fresh &&
    scoped &&
    initial &&
    first?.seen !== undefined &&
    first.seen >= 0 &&
    first.abort !== undefined &&
    Number.isFinite(first.abort) &&
    first.seen < 3000 &&
    first.seen < first.abort &&
    d.hold_started &&
    original?.outcome === 'Created' &&
    original.id === d.held_request &&
    first.held === original.id &&
    first.order === original.order_id
  )
  const receipts = j.attempts.filter((a) => a.receipt != null).length
  const same = !!(
    first &&
    again &&
    original &&
    retry &&
    first.ticket.reference === ref &&
    again.ticket.reference === ref &&
    equal(original.terms, first.ticket) &&
    equal(original.terms, retry.terms) &&
    equal(retry.terms, again.ticket)
  )
  const duplicate = target.find((r, i) =>
    target.slice(0, i).some((prev) => equal(prev.o, r.o)),
  )
  const changed =
    requests.some((q) => q.outcome === 'Conflict') ||
    (original && retry && !equal(original.terms, retry.terms))
  const replay = !!(
    same &&
    initial &&
    original &&
    retry &&
    equal(initial.o, original.terms) &&
    retry.order_id === initial.o.id &&
    retry.outcome === 'Replayed' &&
    requests.length === 2 &&
    requests[0] === original &&
    original.id !== retry.id &&
    target.length === 1
  )
  const browser = !!(
    first &&
    !first.retry &&
    first.status === undefined &&
    again?.retry &&
    j.attempts.length === 2 &&
    first.id !== again.id &&
    again.start >= first.start + (first.abort ?? Infinity) &&
    again.status === 200 &&
    again.result === 'R-' + retry?.id &&
    again.receipt === initial?.o.id &&
    receipts === 1 &&
    again.response !== undefined &&
    Number.isFinite(again.response) &&
    again.response >= 0 &&
    again.abort === undefined
  )
  const recovered = !!(
    original &&
    initial &&
    requests.length === 1 &&
    j.attempts.length === 1 &&
    j.lookups.some((l) => l.ids.includes(initial.o.id))
  )
  if (!verified)
    gaps.add('Verify the committed order and timeout in a fresh run.')
  if (
    !initial ||
    !original ||
    !equal(initial.o, original.terms) ||
    !equal(original.terms, first.ticket)
  )
    gaps.add('Link the original request to its accepted order.')
  if (again && !duplicate && !changed && (!replay || !browser))
    gaps.add(
      'Check both submissions, the replay response and the visible receipt.',
    )
  if (!again && !recovered && !awaiting) gaps.add('Verify the recovery action.')
  const hold = !!duplicate || errors.size > 0
  let verdict = 'Inconclusive',
    reason = [...gaps][0] || 'I need both attempts to verify the retry.'
  if (hold) {
    verdict = 'Hold release'
    if (duplicate) {
      const risk =
        duplicate.open > 0
          ? 'O-' +
            duplicate.o.id +
            ' could still trade another ' +
            duplicate.open +
            ' units.'
          : 'O-' +
            duplicate.o.id +
            ' traded another ' +
            duplicate.filled +
            ' units.'
      const matches =
        completeLedger &&
        stored(d.position?.net) &&
        Number(d.position.net) === net
      reason =
        'I’d hold the release. ' +
        (matches && duplicate.open > 0
          ? 'The position of ' + signed(net) + ' matches the fills, but ' + risk
          : risk) +
        ' I’d retest the same instruction after the fix.'
      if (errors.size) reason += ' ' + [...errors][0]
    } else
      reason =
        [...errors][0] + ' I’d trace the affected records before release.'
    if (duplicate && !verified)
      reason +=
        ' The duplicate is recorded even though the timeout sequence is unverified.'
  } else if (!fresh || !scoped) {
    reason = 'I need a fresh snapshot before making a decision.'
  } else if (changed) {
    reason =
      'The terms changed. I’d repeat with the original terms to test an unchanged retry.'
  } else if (awaiting && !again && requests.length === 1) {
    verdict = 'Awaiting recovery'
    reason = 'I’ll check how the server handles the next action.'
  } else if (recovered && target.length === 1) {
    verdict = 'Recovered'
    reason = 'Status lookup found the original order. Retry remains untested.'
  } else if (!gaps.size && replay && browser && verified) {
    verdict = 'Retry case passed'
    reason =
      'The retry returned the original order without increasing exposure. I’d accept this case and review the remaining release checks separately.'
  }
  const checks = [
    [
      'Order count',
      requests.length +
        ' submission' +
        (requests.length === 1 ? '' : 's') +
        ' for ' +
        ref +
        ' · ' +
        target.length +
        ' distinct order' +
        (target.length === 1 ? '' : 's') +
        ' · ' +
        receipts +
        ' visible receipt' +
        (receipts === 1 ? '' : 's'),
    ],
    [
      'Business terms',
      changed
        ? 'Changed terms or conflict'
        : same
          ? 'Both submissions match the original instruction.'
          : again
            ? 'Unverified'
            : 'No retry observed.',
    ],
    [
      'Recovery',
      recovered
        ? 'Lookup only · retry untested'
        : replay && browser
          ? 'HTTP 200 · original order returned'
          : duplicate
            ? 'Multiple accepted orders with matching terms.'
            : awaiting
              ? 'No action yet.'
              : 'Check the browser and server records.',
    ],
    [
      'Timing',
      verified ? 'Read before the deadline and timeout.' : 'Unverified',
    ],
    [
      'Execution totals',
      filled +
        ' filled · ' +
        open +
        ' open · stored ' +
        (d.position?.gross ?? '—') +
        ' filled, ' +
        (d.position?.open ?? '—') +
        ' open',
    ],
    [
      'Net position',
      'Buys minus sells from zero · ' +
        signed(net) +
        ' calculated · ' +
        (stored(d.position?.net) ? signed(Number(d.position.net)) : '—') +
        ' stored',
    ],
  ]
  return {
    rows,
    net,
    open,
    filled,
    contribution,
    verified,
    verdict,
    reason,
    hold,
    checks,
    errors: [...errors],
    gaps: [...gaps],
    duplicate,
    ref,
  }
}
