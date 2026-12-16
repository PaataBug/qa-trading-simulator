import walkthrough from './walkthrough.json'
import { useEffect, useState } from 'react'
import data from './recordings.json'

type Run = (typeof data.runs)[number]
const names: Record<string, string> = {
  hidden: 'Hidden duplicate',
  defect: 'Two fills',
  corrected: 'Corrected',
}
const examples = ['hidden', 'defect', 'corrected'].map(
  (mode) => data.runs.find((r) => r.mode === mode)!,
)
const fixed = examples[2]
const chapters = ['follow', 'compare', 'test']
const titles = ['Follow the retry', 'Compare', 'See the test']
function valid(r: Run) {
  return (
    r &&
    Number.isFinite(r.observedMs) &&
    r.observedMs >= 0 &&
    r.observedMs < 3000 &&
    r.timeoutMs >= 3000 &&
    r.calls?.length === 2 &&
    r.calls[1].startMs > r.timeoutMs &&
    r.orders?.length > 0 &&
    r.fills?.length > 0
  )
}
export const hasEvidence = examples.every(valid)
function Timeline({ run: r }: { run: Run }) {
  const [event, pick] = useState(1)
  const [a, b] = r.calls
  const t = a.terms
  const steps = [
    [
      '0 ms',
      'Submit',
      'Browser',
      t.side +
        ' ' +
        t.quantity +
        ' ' +
        t.instrument +
        ' · ' +
        t.kind +
        ' · ' +
        t.reference,
      'I submitted one instruction. The service held the first reply after committing the order.',
    ],
    [
      r.observedMs + ' ms',
      'Read the ledger',
      'Independent SQL read',
      a.request +
        ' → ' +
        a.order +
        ' → ' +
        r.fills.find((f) => f.order === a.order)?.id,
      'The first 100 units had already filled by this read. This is when I saw the row. The commit happened earlier.',
    ],
    [
      r.timeoutMs + ' ms',
      'Time out',
      'Browser',
      'TimeoutError · no reply',
      'The browser stopped waiting at its three-second deadline. It could not tell whether the order had gone through.',
    ],
    [
      b.startMs + ' ms',
      'Retry order',
      'Browser → API',
      b.request + ' → HTTP ' + b.http + ' · ' + b.outcome + ' ' + b.order,
      'I reused A17 with unchanged terms. The trader saw one confirmation. I checked the order ID behind it.',
    ],
    [
      'Final',
      'Reconcile',
      'API + SQL',
      r.orders.length +
        ' accepted · ' +
        r.fills.length +
        ' filled · +' +
        r.net +
        ' net',
      r.orders
        .map(
          (o) => o.id + ' has ' + o.filled + ' filled and ' + o.open + ' open.',
        )
        .join(' '),
    ],
  ]
  const s = steps[event]
  return (
    <div className="evidencePair">
      <div className="trail" role="group" aria-label="Recorded events">
        {steps.map(([time, title], i) => (
          <button
            key={title}
            aria-pressed={i === event}
            onClick={() => pick(i)}
          >
            {title}
            <span>{time}</span>
          </button>
        ))}
      </div>
      <div className="detail" aria-live="polite">
        <small>
          {r.id} / {s[2]}
        </small>
        <h3>{s[3]}</h3>
        <p>{s[4]}</p>
        <small>Elapsed from the first POST</small>
      </div>
    </div>
  )
}
function Compare({ run: r }: { run: Run }) {
  const rows: [string, (a: Run) => string][] = [
    ['First order', (a) => a.calls[0].order],
    ['Retry', (a) => a.calls[1].outcome + ' ' + a.calls[1].order],
    ['Fills', (a) => a.fills.map((f) => f.id).join(' · ')],
    ['Position', (a) => '+' + a.net],
    ['Still open', (a) => a.open + ' units'],
  ]
  return (
    <>
      <table className="ledger" aria-label="Orders after retry">
        <thead>
          <tr>
            <th scope="col">Run</th>
            {[r, fixed].map((a) => (
              <th key={a.id} scope="col">
                {names[a.mode]}
                <small>{a.id}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, value], i) => (
            <tr key={key} className={i === 1 ? 'delta' : ''}>
              <th scope="row">{key}</th>
              <td>
                {i === 4 && r.open ? <strong>{value(r)}</strong> : value(r)}
              </td>
              <td>{value(fixed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="finding">
        <strong>I’d hold the release.</strong>{' '}
        {r.open
          ? 'O-302 could fill later and take the position to +200.'
          : 'Both orders filled. The trader bought twice the intended quantity.'}
      </p>
      <small>
        Separate runs can reuse order numbers. Compare IDs within each column.
      </small>
    </>
  )
}
function Proof({ run: r }: { run: Run }) {
  const [a, b] = r.calls
  return (
    <div className="evidencePair">
      <div className="proof">
        <small>
          Playwright · {data.source} · line {data.line}
        </small>
        <pre>
          <code>{data.assertion}</code>
        </pre>
        <p>
          <strong>{r.result === 'failed' ? 'Failed' : 'Passed'}</strong> ·
          Expected 1, received {r.orders.length}
        </p>
        <p>{r.orders.map((o) => o.id).join(' and ')} for A17</p>
        <small>
          Test file · SHA-256
          <br />
          {data.sha256}
        </small>
      </div>
      <div className="detail">
        <small>Chromium / {r.id} · Trace excerpt</small>
        <h3>Two POSTs, one confirmation</h3>
        <p>
          {a.request} → no response
          <br />
          {b.request} → HTTP {b.http} · {b.outcome} {b.order}
        </p>
        <p>
          I matched the attempts to SQL. At {r.observedMs} ms, {a.order} already
          existed. The browser timed out at {r.timeoutMs} ms.
        </p>
        <p>
          {r.fills
            .map((f) => f.id + ' → ' + f.order + ' · ' + f.quantity + ' units')
            .join(' / ')}
        </p>
      </div>
    </div>
  )
}
export function Investigation() {
  const [page, set] = useState(1)
  const [choice, select] = useState(0)
  useEffect(() => {
    const sync = () => {
      const idx = chapters.indexOf(location.hash.slice(1))
      if (idx < 0) return
      set(idx)
      requestAnimationFrame(() =>
        document.getElementById(chapters[idx])?.focus({ preventScroll: true }),
      )
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const index = choice === 2 && page === 1 ? 0 : choice
  const r = examples[index]
  const complete = hasEvidence
  return (
    <section className="folio" aria-labelledby="folioTitle">
      {chapters.map((id) => (
        <span className="anchor" key={id} id={id} tabIndex={-1} />
      ))}
      <div className="kicker">
        <b>Case 01 &nbsp; / &nbsp; A17</b>
        <span>Recorded simulation</span>
      </div>
      <h2 id="folioTitle">
        {!complete ? (
          <>
            Evidence <i>incomplete.</i>
          </>
        ) : page === 0 ? (
          <>
            Follow <i>the retry.</i>
          </>
        ) : page === 2 ? (
          <>
            One reference. <i>How many orders?</i>
          </>
        ) : index === 0 ? (
          <>
            Same position. <i>Different risk.</i>
          </>
        ) : (
          <>
            One instruction. <i>Two fills.</i>
          </>
        )}
      </h2>
      {!complete ? (
        <p role="status">
          Inconclusive. A recording lacks a verified pre-timeout observation or
          supporting records. I’d repeat the run before drawing a conclusion.
        </p>
      ) : (
        <>
          <p className="lead">
            {page === 0
              ? 'Select an event to see what I could prove at each step.'
              : page === 2
                ? 'I counted distinct accepted orders for A17. Two requests alone wouldn’t prove a duplicate.'
                : index === 0
                  ? 'Both runs show +100. I followed the retry to see what could still execute.'
                  : 'The second order filled immediately. This time the position exposed the duplicate.'}
          </p>
          <div className="chapters">
            {chapters.map((id, i) => (
              <a
                href={'#' + id}
                key={id}
                aria-current={i === page ? 'page' : undefined}
                onClick={() => {
                  if (i === 1 && choice === 2) select(0)
                }}
              >
                {titles[i]}
              </a>
            ))}
            <a href="#release">Decision ↘</a>
          </div>
          <div className="switcher" role="group" aria-label="Recording">
            {examples.slice(0, page === 1 ? 2 : 3).map((a, i) => (
              <button
                key={a.id}
                aria-pressed={index === i}
                onClick={() => select(i)}
              >
                {names[a.mode]}
              </button>
            ))}
          </div>
          {page === 0 ? (
            <Timeline run={r} />
          ) : page === 1 ? (
            <Compare run={r} />
          ) : (
            <Proof run={r} />
          )}
          <div className="folioFoot">
            <a
              download="A17.json"
              href={
                'data:application/json;charset=utf-8,' +
                encodeURIComponent(JSON.stringify(data, null, 2) + '\n')
              }
            >
              Evidence · JSON ↓
            </a>
            <a
              download="Trace-walkthrough.md"
              href={
                'data:text/markdown;charset=utf-8,' +
                encodeURIComponent(walkthrough.text)
              }
            >
              Trace notes ↓
            </a>
            <a href={page === 2 ? '#release' : '#' + chapters[page + 1]}>
              {page === 2 ? 'My decision' : titles[page + 1]} →
            </a>
          </div>
          <noscript>
            Enable JavaScript to switch recordings. The comparison and evidence
            download work offline.
          </noscript>
        </>
      )}
    </section>
  )
}
