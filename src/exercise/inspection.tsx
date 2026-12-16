import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon, time } from '../lab/records'
import { journal, type Scope, type Evidence, type Entry } from './observations'
import { reconcile } from './reconcile'
import { signed } from '../desk/preview'
import './inspection.css'
import './decision.css'
import { Comparison } from './comparison'
import { labels, previousRuns, type Scenario, type Connection } from './archive'
type Props = {
  scope: Connection
  repeat?: (mode: Scenario) => void
  read: (c: Connection, signal?: AbortSignal) => Promise<Evidence>
  back: () => void
  awaiting: boolean
}
const ms = (n?: number) =>
  n === undefined ? 'Unverified' : Math.round(n).toLocaleString('en-US') + ' ms'
const precise = (n?: number) =>
  n === undefined ? 'Unavailable' : n.toFixed(1) + ' ms'
const oid = (id?: number | null) => (id ? 'O-' + id : 'None')
const rid = (id: number) => 'R-' + id
type Step = {
  key: string
  title: string
  value: string
  question: string
  detail: ReactNode
}
function facts(rows: Record<string, ReactNode>) {
  return (
    <dl>
      {Object.entries(rows).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? 'Unavailable'}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Inspection({ scope, repeat, read, back, awaiting }: Props) {
  const name = labels[scope.scenario]
  const [runs] = useState(previousRuns)
  const [comparing, setComparing] = useState(false)
  const [mode, setMode] = useState<Scenario>(
    scope.scenario === 'corrected' ? 'hidden' : 'corrected',
  )
  const [archivedSelection, setArchivedSelection] = useState({
    run: '',
    step: '',
  })
  function compareView(on: boolean) {
    setComparing(on)
    window.scrollTo(0, 0)
    if (!on)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>('.caseLine button')
          ?.focus({ preventScroll: true }),
      )
  }
  const [data, setData] = useState<Evidence>()
  const [state, setState] = useState<'reading' | 'ready' | 'failed'>('reading')
  const [selected, select] = useState('')
  async function refresh() {
    setState('reading')
    try {
      setData(await read(scope))
      setState('ready')
    } catch {
      setState('failed')
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  const j = journal(scope)
  const first = j.attempts[0]
  return (
    <main className="inspection">
      {comparing && data && state === 'ready' ? (
        <Comparison
          archiveOnly={!repeat || !first}
          runs={runs}
          current={{ conn: scope, log: j }}
          data={data}
          read={read}
          close={() => compareView(false)}
          details={({ conn, log }, d) => (
            <History
              scope={conn}
              d={d}
              j={log}
              selected={
                archivedSelection.run === conn.run ? archivedSelection.step : ''
              }
              select={(step) => setArchivedSelection({ run: conn.run, step })}
              awaiting={false}
              fresh
            />
          )}
        />
      ) : (
        <>
          <div className="caseLine">
            <strong>● {name}</strong>
            <span>
              Run <code title={scope.run}>{scope.run.slice(0, 8)}</code>
            </span>
            <code>{scope.reference}</code>
            {first && (
              <span>
                {first.ticket.side} {first.ticket.quantity}{' '}
                {first.ticket.instrument}
              </span>
            )}
            {!!runs.length && state === 'ready' && (
              <button
                className="quickCompare"
                onClick={() => compareView(true)}
              >
                {repeat && first ? 'View comparison' : 'Previous runs'}
              </button>
            )}
            <button disabled={state === 'reading'} onClick={refresh}>
              <Icon name="refresh" />
              {state === 'reading' ? 'Reading…' : 'Refresh evidence'}
            </button>
          </div>
          {state === 'failed' && (
            <p role="alert" className="warning">
              {data
                ? 'Stale evidence · Last synced at ' + time(data.asOf) + '.'
                : 'Evidence unavailable.'}{' '}
              Refresh to try again.
            </p>
          )}
          {data && (
            <History
              scope={scope}
              d={data}
              j={j}
              selected={selected}
              select={select}
              awaiting={awaiting}
              fresh={state === 'ready'}
            />
          )}
        </>
      )}
      {repeat && state === 'ready' && first && !comparing && (
        <p className="repeatHint">
          {!runs.length ? 'Complete a second run to compare. ' : ''}Repeat
          archives this run and opens an unsent draft with the same terms.
        </p>
      )}
      <div className="runActions">
        <button className="backDesk" aria-label="Back to desk" onClick={back}>
          ← Back to desk
        </button>
        {repeat && state === 'ready' && first && !comparing && (
          <>
            <button
              className="compareButton"
              disabled={!runs.length}
              onClick={() => compareView(true)}
            >
              Compare runs
            </button>
            <div className="repeatGroup">
              <button className="repeat" onClick={() => repeat(mode)}>
                Repeat{' '}
                {mode === 'defect'
                  ? 'with defect'
                  : 'with ' + labels[mode].toLowerCase()}{' '}
                <Icon name="arrow" />
              </button>
              <label>
                ▾
                <select
                  aria-label="Repeat scenario"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as Scenario)}
                >
                  {(Object.keys(labels) as Scenario[]).map((k) => (
                    <option key={k} value={k}>
                      {labels[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
function History({
  scope,
  d,
  j,
  selected,
  select,
  awaiting,
  fresh,
}: {
  scope: Scope
  d: Evidence
  j: ReturnType<typeof journal>
  selected: string
  select: (k: string) => void
  awaiting: boolean
  fresh: boolean
}) {
  const steps: Step[] = []
  const first = j.attempts[0]
  const original = d.requests.find((q) => q.attempt === first?.id)
  const retry = d.requests.find((q) =>
    j.attempts.some((a) => a.retry && a.id === q.attempt),
  )
  const report = reconcile(d, j, scope, fresh, awaiting)
  const { verified } = report
  const showDecision = !!(
    d.requests.length ||
    d.orders.length ||
    j.attempts.length ||
    d.executions.length
  )
  const proof = verified
    ? 'First order visible in PostgreSQL at ' +
      ms(first.seen) +
      ', before the browser timed out at ' +
      ms(first.abort) +
      '.'
    : 'Timing unverified. A linked database read before both the deadline and the browser timeout is required.'
  const link = (id?: number | null) =>
    id && d.orders.some((o) => o.id === id) ? (
      <button className="orderLink" onClick={() => select('o' + id)}>
        {oid(id)}
      </button>
    ) : (
      oid(id)
    )
  function fields(q: Entry) {
    const a = j.attempts.find((x) => x.id === q.attempt)
    return {
      'Request ID': rid(q.id),
      Reference: q.reference,
      'Order terms':
        [q.terms.side, q.terms.quantity, q.terms.instrument]
          .filter(Boolean)
          .join(' ') || 'Invalid',
      'Order type': q.terms.kind,
      'Order ID': link(q.order_id),
      'Browser result': a?.status
        ? a.status + (a.status === 201 ? ' Created' : '')
        : a?.abort !== undefined
          ? 'Timeout'
          : 'Unavailable',
      'Receipt shown': a?.receipt ? oid(a.receipt) : 'Not observed',
    }
  }
  function comparison(a: Entry, b: Entry) {
    const left = fields(a),
      right = fields(b)
    return (
      <div className="diff">
        <div>
          <span />
          <b>First attempt</b>
          <b>Retry</b>
        </div>
        {(Object.keys(left) as (keyof typeof left)[]).map((k) => (
          <div key={k}>
            <span>{k}</span>
            <span>{left[k]}</span>
            <span
              className={
                k === 'Order ID' && a.order_id !== b.order_id ? 'different' : ''
              }
            >
              {right[k]}
            </span>
          </div>
        ))}
      </div>
    )
  }
  const events = [...d.events].sort((a, b) => a.seq - b.seq)
  const seq = (q: Entry) =>
    events.find((e) => e.action.startsWith(rid(q.id) + ' ·'))?.seq
  const ordered = [...d.requests].sort(
    (a, b) => (seq(a) ?? Infinity) - (seq(b) ?? Infinity),
  )
  let accepted = 0
  for (const q of ordered) {
    const a = j.attempts.find((x) => x.id === q.attempt)
    const compare = a?.retry && original
    const o = d.orders.find((x) => x.id === q.order_id)
    steps.push({
      key: 'r' + q.id,
      title: a?.retry ? 'Retry order' : a ? 'Order submitted' : 'Order request',
      value: rid(q.id),
      question: compare
        ? 'Did the retry create another order?'
        : 'What did the trader request?',
      detail: (
        <>
          {compare
            ? comparison(compare, q)
            : facts({ Account: d.account, ...fields(q) })}
          <details>
            <summary>View request details</summary>
            {facts({
              'Server sequence': seq(q),
              'Server record': q.received_at,
              Outcome: q.outcome,
              'Browser attempt': a?.id,
              'Sent by browser':
                a &&
                [
                  a.ticket.reference,
                  a.ticket.side,
                  a.ticket.quantity,
                  a.ticket.instrument,
                  a.ticket.kind,
                ].join(' · '),
              'Response after': precise(a?.response),
            })}
          </details>
        </>
      ),
    })
    if (q.outcome === 'Created' && o) {
      accepted++
      steps.push({
        key: 'o' + o.id,
        title: accepted === 2 ? 'Second order accepted' : 'Order accepted',
        value: oid(o.id),
        question: 'What did the server accept?',
        detail: facts({
          'Order ID': oid(o.id),
          'From request': rid(q.id),
          Reference: o.reference,
          Terms: o.side + ' ' + o.quantity + ' ' + o.instrument,
          Status: o.state,
          Filled: o.filled,
          Open: o.outstanding,
          'PostgreSQL · accepted': o.accepted_at,
        }),
      })
      for (const e of events) {
        const f = d.executions.find(
          (x) => x.order_id === o.id && e.action === 'Execution ' + x.id,
        )
        if (f)
          steps.push({
            key: f.id,
            title: 'Execution',
            value: f.id,
            question: 'Which order traded?',
            detail: facts({
              'Execution ID': f.id,
              'Parent order': link(o.id),
              Quantity: f.quantity,
              'Position change': (f.side === 'Buy' ? '+' : '−') + f.quantity,
              'Server sequence': e.seq,
              'PostgreSQL · executed': f.executed_at,
            }),
          })
      }
    }
    if (q.id === d.held_request && d.hold_started)
      steps.push({
        key: 'hold',
        title: 'Response withheld',
        value: rid(q.id),
        question: 'Which reply was interrupted?',
        detail: facts({
          Request: rid(q.id),
          Order: link(q.order_id),
          'Post-commit hold': d.hold_started,
          Source: 'Exercise server · PostgreSQL',
        }),
      })
    if (a?.abort !== undefined)
      steps.push({
        key: 'timeout' + q.id,
        title: 'Browser timeout',
        value: ms(a.abort),
        question: 'Was the order visible before timeout?',
        detail: (
          <>
            {facts({
              Request: rid(q.id),
              'Independent read': precise(a.seen),
              Deadline: a.retry ? '8,000 ms' : '3,000 ms',
              'Timeout signal': precise(a.abort),
            })}
            <p>
              Elapsed from submit on one browser clock. The read shows when the
              browser saw the committed order, not the exact commit time.
            </p>
          </>
        ),
      })
  }
  for (const a of j.attempts.filter(
    (a) => !d.requests.some((q) => q.attempt === a.id),
  )) {
    steps.push({
      key: a.id,
      title: a.retry ? 'Retry sent' : 'Submit attempted',
      value: 'Unlinked',
      question: 'Did the server record this attempt?',
      detail: facts({
        'Browser attempt': a.id,
        'Server request': 'Unverified',
        'Timeout signal': precise(a.abort),
      }),
    })
  }
  j.lookups.forEach((l, i) =>
    steps.push({
      key: 'lookup' + i,
      title: l.label,
      value: l.ids.map(oid).join(', ') || 'No match',
      question: 'What did the lookup return?',
      detail: facts({
        'Matching orders': l.ids.map((id) => <span key={id}>{link(id)} </span>),
        'Browser submissions': l.count,
        'Lookup completed': l.at,
        Source: 'Browser · read only',
      }),
    }),
  )
  const fallback = retry
    ? 'r' + retry.id
    : j.lookups.length
      ? 'lookup' + (j.lookups.length - 1)
      : original && first.abort !== undefined
        ? 'timeout' + original.id
        : steps[0]?.key
  const active =
    steps.find((s) => s.key === selected) ??
    steps.find((s) => s.key === fallback)
  const number = (i: number) => String(i + 1).padStart(2, '0')
  const same =
    original &&
    retry &&
    original.reference === retry.reference &&
    (['side', 'quantity', 'kind', 'instrument'] as const).every(
      (k) => original.terms[k] === retry.terms[k],
    )
  const pair =
    same &&
    original.outcome === 'Created' &&
    retry.outcome === 'Created' &&
    original.order_id !== retry.order_id
  const second = d.orders.find((o) => o.id === retry?.order_id)
  const initial = d.orders.find((o) => o.id === original?.order_id)
  return (
    <>
      <div className="finding">
        <div className="resultTitle">
          <h1>
            {pair ? (
              <>
                Two orders for <em>one instruction.</em>
              </>
            ) : same &&
              retry.outcome === 'Replayed' &&
              retry.order_id === original.order_id ? (
              <>
                The retry returned <em>the same order.</em>
              </>
            ) : awaiting ? (
              <>
                Awaiting <em>recovery.</em>
              </>
            ) : j.lookups.length ? (
              <>
                Order <em>lookup.</em>
              </>
            ) : (
              <>
                Inspect <em>this run.</em>
              </>
            )}
          </h1>
          {showDecision && report.verdict !== 'Awaiting recovery' && (
            <strong
              role="status"
              className={
                'verdict ' +
                (report.hold
                  ? 'hold'
                  : report.verdict === 'Retry case passed'
                    ? 'pass'
                    : '')
              }
            >
              {report.hold && (
                <svg
                  width="19"
                  height="22"
                  viewBox="0 0 20 22"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <path d="M2 21V2c6-4 10 4 16 0v10c-6 4-10-4-16 0" />
                </svg>
              )}
              {report.verdict}
            </strong>
          )}
        </div>
        <p>
          {pair && second && initial?.state === 'Filled'
            ? second.outstanding
              ? 'The first order filled. The retry left another ' +
                second.outstanding +
                ' units open.'
              : 'The first order filled. The retry filled another ' +
                second.filled +
                ' units.'
            : awaiting
              ? 'Return to the desk to check status or retry the original instruction.'
              : steps.length
                ? d.requests.length +
                  ' submission' +
                  (d.requests.length === 1 ? '' : 's') +
                  ' · ' +
                  d.orders.length +
                  ' accepted order' +
                  (d.orders.length === 1 ? '' : 's') +
                  ' · ' +
                  d.executions.length +
                  ' execution' +
                  (d.executions.length === 1 ? '' : 's')
                : 'Submit an order on the trading desk to start the event history.'}
        </p>
      </div>
      {active && (
        <>
          <div className="history">
            <h2>Event history</h2>
            {steps.map((s, i) => (
              <button
                key={s.key}
                className="step"
                aria-pressed={active === s}
                onClick={() => select(s.key)}
              >
                <span>{number(i)}</span>
                <span>{s.title}</span>
                <span>{s.value}</span>
              </button>
            ))}
            <section
              className="detail"
              tabIndex={-1}
              aria-live="polite"
              style={
                {
                  '--rows': steps.length + 1,
                  '--mobile': steps.indexOf(active) + 3,
                } as CSSProperties
              }
            >
              <strong>
                {number(steps.indexOf(active))} / {active.title}
              </strong>
              <h2>{active.question}</h2>
              {active.detail}
            </section>
          </div>
          {first && (
            <p className={'proof ' + (verified ? 'verified' : '')}>
              <Icon name={verified ? 'done' : 'clock'} />
              {proof}
            </p>
          )}
        </>
      )}
      {showDecision && (
        <Decision
          report={report}
          choose={(id) => {
            select('o' + id)
            requestAnimationFrame(() => {
              document.querySelector<HTMLElement>('.detail')?.focus()
            })
          }}
        />
      )}
    </>
  )
}
function Decision({
  report: r,
  choose,
}: {
  report: ReturnType<typeof reconcile>
  choose: (id: number) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const others = r.rows.some(({ o }) => o.reference !== r.ref)
  return (
    <section className="decision" aria-labelledby="totalsTitle">
      <div className="totals">
        <h2 id="totalsTitle">Orders and executions</h2>
        <div>
          Filled <b>{r.filled}</b> Open{' '}
          <b className={r.open ? 'warning' : ''}>{r.open}</b> Net position{' '}
          <b>{signed(r.net)}</b>
        </div>
      </div>
      {others && (
        <p>
          All references in this run · {r.ref} contributed{' '}
          {signed(r.contribution)} to the net position.
        </p>
      )}
      <table aria-label="Reconciled orders">
        <thead>
          <tr>
            {[
              'Order ID',
              'Execution',
              'Requested',
              'Filled',
              'Open',
              'Status',
            ].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r.rows.map(({ o, executions, filled, open }) => (
            <tr
              key={o.id}
              className={r.duplicate?.o.id === o.id ? 'extra' : ''}
            >
              <td data-label="Order ID">
                <button className="orderLink" onClick={() => choose(o.id)}>
                  O-{o.id}
                </button>
                {others && ' · ' + o.reference}
              </td>
              <td data-label="Execution">
                {executions.map((f) => f.id).join(', ') || 'None'}
              </td>
              <td data-label="Requested">{o.quantity}</td>
              <td data-label="Filled">{filled}</td>
              <td data-label="Open" className={open ? 'warning' : ''}>
                {open}
              </td>
              <td data-label="Status">{o.state}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="call">
        <h2>My release decision</h2>
        <button
          aria-expanded={expanded}
          aria-controls="checks"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Hide checks' : 'Show checks'}
          <span aria-hidden="true">{expanded ? '↑' : '↓'}</span>
        </button>
      </div>
      <p className="reason">{r.reason}</p>
      <div id="checks" hidden={!expanded}>
        {r.checks.map(([label, detail]) => (
          <div key={label}>
            <strong>{label}</strong>
            <span>{detail}</span>
          </div>
        ))}
        {r.rows.map(({ o, executions, filled, open }) => (
          <div key={o.id}>
            <strong>
              O-{o.id} · {o.side}
            </strong>
            <span>
              {executions
                .map((f) => f.id + ' (' + f.quantity + ')')
                .join(' + ') || 'No fills'}{' '}
              · {o.quantity} − {filled} = {open} open · stored {o.filled}{' '}
              filled, {o.outstanding} open
            </span>
          </div>
        ))}
        {r.errors.map((s) => (
          <div key={s} className="warning">
            <strong>Mismatch</strong>
            <span>{s}</span>
          </div>
        ))}
        {r.gaps.map((s) => (
          <div key={s}>
            <strong>Evidence needed</strong>
            <span>{s}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
