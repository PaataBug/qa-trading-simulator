import { useEffect, useLayoutEffect, useState } from 'react'
import data from './release.json'
import copy from './review-copy.json'
import historyData from './history.json'
import pdf from '../docs/Release-decision.pdf'

const rows = data.rows
const extended = historyData.runs.find((r) => r.id === 'fbaee078-632')
const gap = historyData.runs.find((r) => r.id === 'e66b65cc-5d1')
export const supported =
  Array.isArray(rows) &&
  rows.length === 4 &&
  rows.every((r, i) => {
    const hidden = i < 2
    const id = i % 2 ? 303 : 301
    return (
      r &&
      r.run === (hidden ? 'c230594d-86c' : '361558a2-4c1') &&
      r.mode === (hidden ? 'hidden' : 'corrected') &&
      r.rep === 1 + (i % 2) &&
      [r.observed, r.abort, r.retry].every(Number.isFinite) &&
      r.observed >= 0 &&
      r.observed < 3000 &&
      r.abort >= 3000 &&
      r.retry > r.abort &&
      r.http === (hidden ? 201 : 200) &&
      r.ids?.length === 1 + Number(hidden) &&
      r.ids[0] === id &&
      (!hidden || r.ids[1] === id + 1) &&
      r.fill === 'F-' + id &&
      r.requests?.length === 2 &&
      r.requests[0] === id - 200 &&
      r.requests[1] === id - 199 &&
      r.net === 100 &&
      r.filled === 100 &&
      r.open === (hidden ? 100 : 0)
    )
  }) &&
  extended?.checks.length === 25 &&
  extended.checks.every((c) => c.outcome === 'Passed') &&
  gap?.checks[0]?.outcome === 'Inconclusive'

const tabs = ['Release risks', 'Timeline', 'Test strategy', 'Response plan']
const paths = ['risk', 'timeline', 'strategy', 'response']
function focusReview(view: number) {
  const panel = document.querySelector<HTMLElement>('.leadFocus')
  panel?.focus({ preventScroll: true })
  const target =
    window.innerWidth < 850 && view < 2
      ? panel
      : document.querySelector('.leadNav')
  target?.scrollIntoView({ block: 'start' })
}
const select = (view: number, idx = 0) => {
  const hash = '#release/' + paths[view] + '-' + idx
  if (location.hash === hash) return focusReview(view)
  location.hash = hash
}
const inspect = (index: number, back: string) => {
  location.hash =
    'history/' +
    (index === -1 ? gap!.id : extended!.id) +
    '/' +
    Math.max(0, index) +
    '?release=' +
    back
}
function Risk({ i }: { i: number }) {
  const [label, priority, title, impact, proof, verdict, owner, target] =
    copy.risks[i]
  return (
    <div className="leadGrid">
      <div className="riskList" role="group" aria-label="Choose a release risk">
        {copy.risks.map(([name, p], j) => (
          <button
            key={name}
            aria-pressed={j === i}
            onClick={() => select(0, j)}
          >
            <span>{name}</span>
            <b className={p === 'Blocker' ? 'stop' : ''}>{p}</b>
          </button>
        ))}
      </div>
      <article className="leadFocus" tabIndex={-1} aria-label={label}>
        <small>
          Risk 0{i + 1}　/　{priority}
        </small>
        <h3>{title}</h3>
        <p>{impact}</p>
        <p>
          <b>{target === 'restart' ? 'Proposed check' : 'Evidence'}</b>　{proof}
        </p>
        <p>
          <b>Decision</b>　{verdict}
        </p>
        <p className="mini">Proposed owner · {owner}</p>
        {target === 'timeline' ? (
          <button onClick={() => select(1)}>Follow the retry →</button>
        ) : target === 'restart' ? (
          <button onClick={() => select(2)}>Review the trade-off →</button>
        ) : target === 'core' ? (
          <p className="mini">Core run {data.core} · fb92914 · API and SQL</p>
        ) : (
          <button onClick={() => inspect(Number(target), 'risk-' + i)}>
            Open earlier check · e814673 →
          </button>
        )}
      </article>
    </div>
  )
}
function Timeline({ i }: { i: number }) {
  const r = rows[i],
    fault = r.mode === 'hidden'
  const stages = [
    [
      '0.0',
      'One instruction',
      'I sent a market buy for 100 SIM-A with reference A17.',
    ],
    [
      r.observed.toFixed(1),
      'Acceptance visible',
      'An independent SQL reader saw O-' +
        r.ids[0] +
        ' and fill ' +
        r.fill +
        '. This bounds the commit time.',
    ],
    [
      r.abort.toFixed(1),
      'No confirmation',
      'The browser stopped waiting after its 3000 ms deadline. A timeout alone cannot tell the trader whether the order exists.',
    ],
    [
      r.retry.toFixed(1),
      'Retry sent',
      'I repeated the same terms. The response returned HTTP ' +
        r.http +
        (fault ? ' and created O-' : ' and reused O-') +
        r.ids.at(-1) +
        '.',
    ],
  ]
  return (
    <div className="leadGrid">
      <div>
        <div
          role="group"
          className="riskList"
          aria-label="Select a final clone run"
        >
          {rows.map((row, j) => (
            <button aria-pressed={j === i} key={j} onClick={() => select(1, j)}>
              <span>
                {j < 2 ? 'Hidden duplicate' : 'Corrected retry'} · {row.rep}
                <small>{row.run}</small>
              </span>
              <b className={j < 2 ? 'stop' : ''}>{j < 2 ? 'Hold' : 'Clear'}</b>
            </button>
          ))}
        </div>
        <p className="mini">
          Each run starts its own clock. Match order IDs within a run. The
          earlier replay and test history use separate recordings.
        </p>
      </div>
      <article className="leadFocus" tabIndex={-1}>
        <small>
          {r.run}　/　Rep {r.rep}　/　Chromium
        </small>
        <h3>
          {fault
            ? 'A second order stayed open.'
            : 'The original order survived.'}
        </h3>
        <ol>
          {stages.map(([t, label, detail]) => (
            <li key={label}>
              <b>{t} ms</b>
              <div>
                <strong>{label}</strong>
                <p>{detail}</p>
              </div>
            </li>
          ))}
        </ol>
        <p>
          R-{r.requests[0]} and R-{r.requests[1]} · {r.ids.length} accepted ·{' '}
          {r.filled} filled · {r.open} open · +{r.net} net
        </p>
        <p className="mini">
          order-retry.spec.ts · line 27 · Expected 1, received {r.ids.length}
          <br />
          {data.commit}
        </p>
        <button onClick={() => select(1, (i + 2) % 4)}>
          Compare {fault ? 'corrected retry' : 'hidden duplicate'} →
        </button>
        <button onClick={() => inspect(-1, 'timeline-' + i)}>
          Earlier inconclusive run · e66b65cc →
        </button>
      </article>
    </div>
  )
}
function Strategy() {
  const [short, setShort] = useState(false)
  const minutes = short ? [5, 12, 6, 4, 3] : copy.plan.map((p) => Number(p[0]))
  return (
    <div className="leadGrid leadFocus" tabIndex={-1}>
      <article>
        <small>Proposed allocation · {short ? 30 : 60} minutes</small>
        <h3>What would I protect first?</h3>
        <div className="timebox" role="group" aria-label="Testing time">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              aria-pressed={v === short}
              onClick={() => setShort(v)}
            >
              {v ? 30 : 60} minutes
            </button>
          ))}
        </div>
        <ol>
          {copy.plan.map(([, name, body], j) => (
            <li key={j}>
              <b>{minutes[j]} min</b>
              <div>
                <strong>{name}</strong>
                <p>
                  {short && j === 2
                    ? 'Keep the changed-terms and fresh-reference controls. Defer the concurrent submission race.'
                    : short && j === 3
                      ? 'Prioritize the cross-account denial. Defer the reload matrix.'
                      : body}
                </p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mini">
          I’d mark unfinished checks untested.{' '}
          {short
            ? 'The shorter plan leaves concurrency and reload risks open. It cannot support broader clearance.'
            : 'These are planning estimates. I would stop early for a confirmed blocker.'}
        </p>
      </article>
      <article>
        <small>Deferred · highest priority</small>
        <h3>What if the service restarts?</h3>
        <p>{data.defer}</p>
        <p>
          Without that test I can’t rule out a duplicate after recovery.
          Multiple instances and late venue events would still need separate
          checks.
        </p>
        <h4>Manual exploration plan</h4>
        <p className="mini">
          These manual charters are unexecuted. I’d use an isolated corrected
          run and capture the screen, requests and ledger. Observations below
          came from Playwright.
        </p>
        {copy.charters.map(([name, result, next], j) => (
          <details key={name}>
            <summary>{name}</summary>
            <p>
              <b>Automated</b>　{result}
            </p>
            <p>
              <b>Planned</b>　{next}
            </p>
            <p className="mini">
              {j === 3
                ? 'e814673 · fbaee078-632 · staged responses'
                : 'fb92914 · core ' + data.core}
            </p>
          </details>
        ))}
      </article>
    </div>
  )
}
function Response() {
  return (
    <div className="leadGrid leadFocus" tabIndex={-1}>
      <article>
        <small>Proposed response · simulation</small>
        <h3>When would I reverse my call?</h3>
        <p>
          I’d withdraw clearance if a repeated instruction created a new order,
          if I couldn’t reconcile quantities, or if an account could see another
          trader’s run.
        </p>
        <p>
          Missing timing leaves the cause unresolved. A verified duplicate still
          warrants a hold.
        </p>
        <p>
          <b>Rollback limit</b>　I would never restore the known faulty version
          as a fallback. Keep the action unavailable until a safe path is
          verified.
        </p>
      </article>
      <article>
        {copy.response.map(([label, text]) => (
          <div className="signal" key={label}>
            <strong>{label}</strong>
            <p>{text}</p>
          </div>
        ))}
      </article>
    </div>
  )
}
export function Leadership() {
  const [selection, set] = useState([0, 0])
  const [view, i] = selection
  useEffect(() => {
    const sync = () => {
      const match = /^#release\/(risk|timeline|strategy|response)-(\d)$/.exec(
        location.hash,
      )
      if (!match) return
      const v = paths.indexOf(match[1]),
        j = Number(match[2])
      if (j >= [7, 4, 1, 1][v]) return
      set([v, j])
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useLayoutEffect(() => {
    if (location.hash !== '#release/' + paths[view] + '-' + i) return
    focusReview(view)
  }, [selection])
  const [h, , c] = rows
  return (
    <section className="lead" id="release" aria-labelledby="leadTitle">
      <div className="leadBar">
        <small>03　/　Release review</small>
        <a download="Release-decision.pdf" href={pdf}>
          Decision memo · PDF ↓
        </a>
      </div>
      <div className="leadGrid leadIntro">
        <div>
          <h2 id="leadTitle">
            Would I <i>ship it?</i>
          </h2>
          <p>{data.memo}</p>
          <small>SIM-A　/　A17　/　fb92914</small>
        </div>
        <table>
          <caption>Final clone · first repetition · buy 100 units</caption>
          <thead>
            <tr>
              <th scope="col">Decision</th>
              <th scope="col" className="stop">
                Hold
              </th>
              <th scope="col">Clear retry</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['Version', 'Hidden', 'Corrected'],
              ['Retry', 'New O-' + h.ids[1], 'Same O-' + c.ids[0]],
              ['Net position', '+' + h.net, '+' + c.net],
              ['Still open', h.open + ' units', c.open + ' units'],
            ].map(([a, b, c]) => (
              <tr key={a}>
                <th scope="row">{a}</th>
                <td>{b}</td>
                <td>{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div
        className="leadNav"
        role="group"
        aria-label="Release review sections"
      >
        {tabs.map((t, j) => (
          <button aria-pressed={view === j} key={t} onClick={() => select(j)}>
            {t}
          </button>
        ))}
      </div>
      {view === 0 ? (
        <Risk i={i} />
      ) : view === 1 ? (
        <Timeline i={i} />
      ) : view === 2 ? (
        <Strategy />
      ) : (
        <Response />
      )}
      <div className="leadBar">
        <button
          onClick={() =>
            document
              .querySelector<HTMLElement>('.leadNav button[aria-pressed=true]')
              ?.focus()
          }
        >
          Review sections ↑
        </button>
        <a href="#history">Test history ↓</a>
        <a href="#ai">AI investigation ↓</a>
      </div>
    </section>
  )
}
