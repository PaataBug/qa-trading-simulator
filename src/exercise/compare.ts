import type { Evidence, journal } from './observations'
import type { SavedRun } from './archive'
import { reconcile } from './reconcile'

type Log = ReturnType<typeof journal>
export function path(log: Log) {
  if (log.attempts.length === 2 && log.attempts[1].retry) return 'Retry order'
  if (log.attempts.length === 1 && log.lookups.length) return 'Status lookup'
  return 'Unresolved'
}
function terms(log: Log) {
  const t = log.attempts[0]?.ticket
  return t
    ? [t.reference, t.side, t.quantity, t.instrument, t.kind].join(' · ')
    : ''
}
export function matches(a: Log, b: Log) {
  return (
    !!terms(a) &&
    terms(a) === terms(b) &&
    path(a) === path(b) &&
    path(a) !== 'Unresolved'
  )
}
export function summary({ conn, log }: SavedRun, d: Evidence) {
  const report = reconcile(d, log, conn, true, false)
  const { rows, ref } = report
  const [a, b] = log.attempts
  const original = d.requests.find(
    (q) => a && q.attempt === a.id && q.reference === ref,
  )
  const retry = d.requests.find(
    (q) => b && q.attempt === b.id && q.reference === ref,
  )
  const first = rows.find((r) => r.o.id === original?.order_id)
  const last = rows.find((r) => r.o.id === retry?.order_id)
  const order =
    first && original?.outcome === 'Created' ? 'O-' + first.o.id : 'Unverified'
  const outcome =
    retry?.outcome === 'Created' && last && first && first !== last
      ? 'New order'
      : retry?.outcome === 'Replayed' && last && first === last
        ? 'Original returned'
        : retry?.outcome === 'Conflict'
          ? 'Conflict'
          : 'Unverified'
  const lookup = log.lookups.find((l) => first && l.ids.includes(first.o.id))
  const action = path(log)
  const result =
    action === 'Status lookup'
      ? lookup
        ? 'Found ' + order
        : 'No verified match'
      : outcome + (last ? ' · O-' + last.o.id : '')
  const clock = (n?: number) =>
    n === undefined ? '—' : Math.round(n).toLocaleString('en-US') + ' ms'
  const signed = (n: number) => (n > 0 ? '+' + n : String(n))
  const instruction = a
    ? [a.ticket.side, a.ticket.quantity, a.ticket.instrument].join(' ') +
      ' · ' +
      a.ticket.kind +
      ' · ' +
      ref
    : 'Unavailable'
  const verifiedTerms = !!(
    a &&
    first &&
    original &&
    (!b || retry) &&
    [original, ...(retry ? [retry] : [])].every(
      (q) =>
        q.reference === a.ticket.reference &&
        (['side', 'quantity', 'instrument', 'kind'] as const).every(
          (k) =>
            q.terms[k] === a.ticket[k] &&
            first.o[k] === a.ticket[k] &&
            (!b || b.ticket[k] === a.ticket[k]),
        ),
    )
  )
  const orders = rows.filter((r) => r.o.reference === ref)
  const fills = rows.flatMap((r) => r.executions)
  const values = [
    instruction,
    order,
    report.verified ? clock(a.seen) + ' / ' + clock(a.abort) : 'Unverified',
    action,
    result,
    String(orders.length),
    fills.length + ' · ' + report.filled + ' filled',
    String(report.open),
    signed(report.net),
    report.verdict,
  ]
  const keys = [
    terms(log),
    order === 'Unverified' ? 'missing' : 'accepted',
    String(report.verified),
    action,
    action === 'Status lookup' ? String(!!lookup) : outcome,
    String(orders.length),
    values[6],
    values[7],
    values[8],
    report.verdict,
  ]
  return { report, values, keys, verifiedTerms, action, outcome }
}
export const dimensions = [
  'Instruction',
  'First acceptance',
  'Read / timeout',
  'Recovery',
  'Recovery result',
  'Distinct orders',
  'Executions',
  'Open units',
  'Net position',
  'Decision',
]
export function compare(
  left: ReturnType<typeof summary>,
  right: ReturnType<typeof summary>,
) {
  const a = left.report,
    b = right.report
  if (left.keys[0] !== right.keys[0] || left.action !== right.action)
    return {
      index: -1,
      title: 'Different tests.',
      lead: 'The instruction or recovery action changed. Review each result separately.',
    }
  if (
    !left.verifiedTerms ||
    !right.verifiedTerms ||
    !a.verified ||
    !b.verified ||
    a.gaps.length ||
    b.gaps.length ||
    left.action === 'Unresolved' ||
    (left.action === 'Retry order' &&
      [left, right].some((x) => x.outcome === 'Unverified'))
  )
    return {
      index: -1,
      title: 'Comparison incomplete.',
      lead: 'Check the request links, timing and recovery evidence in each run.',
    }
  const index = left.keys.findIndex((v, i) => v !== right.keys[i])
  const sameNet = a.net === b.net
  const divergence =
    index === 4 &&
    left.action === 'Retry order' &&
    [left.outcome, right.outcome].includes('Original returned') &&
    [left.outcome, right.outcome].includes('New order')
  if (divergence) {
    const duplicate = left.outcome === 'New order' ? a : b
    const risk = duplicate.duplicate
    return {
      index,
      title:
        sameNet && a.open !== b.open
          ? 'Same position. Different risk.'
          : 'The retry changed the outcome.',
      lead:
        'One retry returned the original order. The other ' +
        (risk?.open
          ? 'left another ' + risk.open + ' units open.'
          : risk?.filled
            ? 'traded another ' + risk.filled + ' units.'
            : 'created another order.'),
    }
  }
  return {
    index,
    title: index < 0 ? 'Same observed outcome.' : 'The outcomes diverge.',
    lead:
      index < 0
        ? 'The recovery and totals agree across these runs.'
        : 'The first difference is in ' + dimensions[index].toLowerCase() + '.',
  }
}
