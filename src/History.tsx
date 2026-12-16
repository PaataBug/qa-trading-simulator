import { useEffect, useState } from 'react'
import report from './history.json'
type Run = (typeof report.runs)[number]
type Check = Run['checks'][number]
type Entry = { run: Run; c: Check; i: number }
const entries: Entry[] = report.runs.flatMap((run) =>
  run.checks.map((c, i) => ({ run, c, i })),
)
const suite = (c: Check) =>
  c.report.startsWith('pair')
    ? 'Isolation'
    : c.report === 'smoke'
      ? 'Browser smoke'
      : c.report === 'lifecycle'
        ? 'Lifecycle'
        : c.demo
          ? 'Defect demo'
          : 'Corrected retry'
const labels = ['Source', 'Suite', 'Browser', 'Outcome']
const value = ({ run, c }: Entry) => [
  run.source,
  suite(c),
  c.browser,
  c.outcome,
]
const initial = ['', '', '', '']
const command = (c: Check) =>
  c.report !== 'result' ? 'test:extended' : c.demo ? 'demo:retry' : 'test:retry'
const date = (s: string) => s.slice(0, 10) + ' · ' + s.slice(11, 19) + ' UTC'
const display = (c: Check) =>
  c.report === 'result'
    ? c.demo
      ? 'Hidden duplicate'
      : 'Corrected retry'
    : c.title
const ref = (e: Entry) => e.run.id + '/' + e.i
function Detail({
  entry,
  choose,
}: {
  entry: Entry
  choose: (e: Entry) => void
}) {
  const { run, c } = entry
  const f = c.facts
  const opposite = entries.find(
    (x) =>
      x.c.report === 'result' &&
      x.c.demo !== c.demo &&
      ['Passed', 'Duplicate'].includes(x.c.outcome) &&
      x.c.repetition === c.repetition,
  )
  const a = c.attempts[0]
  const count = (key: string) =>
    run.checks.filter((x) => x.outcome === key).length
  return (
    <aside className="hdetail" aria-label="Selected check">
      <small>
        {suite(c)} · {c.browser} · {c.outcome}
      </small>
      <h3 tabIndex={-1} id="check-focus">
        {c.outcome === 'Duplicate'
          ? 'One retry, two orders.'
          : c.outcome === 'Inconclusive'
            ? 'Timing evidence missing.'
            : c.report === 'result'
              ? 'One order after retry.'
              : c.title}
      </h3>
      {c.report === 'result' && (
        <p>
          {c.outcome === 'Inconclusive'
            ? 'I could not establish a committed order before the browser deadline. I would repeat the run before attributing the failure.'
            : c.demo
              ? 'I expected one A17 order. The retry created a second order. I would hold the release until the original ID is returned.'
              : 'The retry returned the original order. I found one fill and no remaining exposure from an open order.'}
        </p>
      )}
      {f && (
        <>
          <div className="hmetrics">
            {[
              ['Net', f.net > 0 ? '+' + f.net : f.net],
              ['Filled', f.filled],
              ['Open', f.open],
              ['Cancelled', f.cancelled],
            ].map(([k, n]) => (
              <div key={k}>
                <span>{k}</span>
                <strong>{n}</strong>
              </div>
            ))}
          </div>
          <p>
            {f.ids.length
              ? f.ids.map((n) => 'O-' + n).join(' · ')
              : 'No orders'}{' '}
            · {f.requests} ledger request{f.requests === 1 ? '' : 's'}
            {c.http ? ' · Retry HTTP ' + c.http : ''}
          </p>
        </>
      )}
      {c.abort !== null && (
        <p>
          SQL observation{' '}
          {c.observed === null ? 'unavailable' : c.observed.toFixed(1) + ' ms'}{' '}
          · Browser abort {c.abort.toFixed(1)} ms · Deadline 3000 ms
        </p>
      )}
      {c.overlap !== null && (
        <p>
          Paired activity overlapped for {c.overlap} ms. Each account used A17.
        </p>
      )}
      {c.report === 'result' && opposite && (
        <button className="hlink" onClick={() => choose(opposite)}>
          Compare {c.demo ? 'corrected retry' : 'hidden duplicate'} →
        </button>
      )}
      <details open key={ref(entry)}>
        <summary>
          Test source · line {c.line} · {run.commit.slice(0, 7)}
        </summary>
        <code>{c.file}</code>
        <pre>{c.excerpt}</pre>
        <code>
          git show {run.commit}:{c.file}
        </code>
        <p>From that checkout, after setup</p>
        <code>npm run {command(c)}</code>
      </details>
      <details>
        <summary>Run details &amp; evidence</summary>
        <p>
          {run.source} · {run.id} · {date(run.started)}
        </p>
        <p>
          {run.checks.length} checks · {count('Passed')} passed ·{' '}
          {count('Duplicate') + count('Failed')} failed ·{' '}
          {count('Inconclusive')} inconclusive · {count('Skipped')} skipped ·{' '}
          {count('Recovered')} recovered · {count('Missing')} missing
        </p>
        <p>
          {c.title} · {c.key} · Repetition {c.repetition}
        </p>
        {c.attempts.map((t) => (
          <p key={t.retry}>
            {t.retry ? 'Retry ' + t.retry : 'First attempt'} · {t.status} ·
            Worker {t.worker} · {t.duration} ms · {date(t.start)}
          </p>
        ))}
        <p>
          {a
            ? 'Trace unavailable. Raw reports stay private.'
            : 'No attempt report available.'}
        </p>
        <code>
          {c.report}.json · SHA-256{' '}
          {run.reports.find((r) => r.report === c.report)?.digest}
        </code>
      </details>
    </aside>
  )
}
export function History() {
  const [filters, set] = useState(initial)
  const [back, returnTo] = useState('')
  const [selected, pick] = useState('')
  const [limit, show] = useState(6)
  const match = (e: Entry) => filters.every((v, i) => !v || value(e)[i] === v)
  const visible = entries.filter(match)
  const selectedEntry = entries.find((e) => ref(e) === selected) || visible[0]
  function go(e: Entry) {
    const url =
      '#history/' +
      ref(e) +
      '?' +
      new URLSearchParams(filters.map((f, i) => [String(i), f])) +
      (back ? '&release=' + back : '')
    if (location.hash === url)
      document.querySelector('.hdetail')?.scrollIntoView()
    location.hash = url
    pick(ref(e))
  }
  useEffect(() => {
    function sync() {
      if (!location.hash.startsWith('#history/')) return
      const [key, params] = location.hash.slice(9).split('?')
      const q = new URLSearchParams(params)
      const target = q.get('release') || ''
      returnTo(/^(risk-[0-6]|timeline-[0-3])$/.test(target) ? target : '')
      if (!q.has('release')) set(initial.map((_, i) => q.get(String(i)) || ''))
      pick(key)
      const requestedHash = location.hash
      requestAnimationFrame(() => {
        // A quick Back navigation can finish before this frame runs.
        if (location.hash !== requestedHash) return
        document.getElementById('check-focus')?.focus({ preventScroll: true })
        document.querySelector('.hdetail')?.scrollIntoView({ block: 'start' })
      })
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const routine = entries.filter((e) => !e.c.demo)
  const demos = entries.filter((e) => e.c.demo)
  return (
    <section className="history" id="history" aria-labelledby="hist-title">
      <div className="hbar">
        <small>04　/　Test history</small>
        <a href="#compare">← Back to case</a>
      </div>
      <h2 id="hist-title">What ran?</h2>
      <p>
        {routine.filter((e) => e.c.outcome === 'Passed').length} of{' '}
        {routine.length} routine checks passed. I keep {demos.length} deliberate
        defect checks separate.
      </p>
      <p className="hnote">
        16 Dec 2026 · Selected local runs · CI unverified ·{' '}
        {report.runs.reduce((n, r) => n + r.missing.length, 0)} missing reports
      </p>
      <p className="hnote">
        During development, seven checks failed on timestamp precision. I
        aligned the comparisons to milliseconds and reran all 25 extended
        checks.
      </p>
      <div className="hfilters">
        {labels.map((label, i) => (
          <label key={label}>
            {label}
            <select
              value={filters[i]}
              onChange={(ev) => {
                const v = filters.slice()
                v[i] = ev.target.value
                set(v)
                pick('')
                returnTo('')
                show(6)
                history.replaceState(null, '', '#history')
              }}
            >
              <option value="">All</option>
              {[
                ...new Set([
                  ...entries.map((e) => value(e)[i]),
                  ...(i === 3 ? ['Skipped', 'Recovered', 'Missing'] : []),
                ]),
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        <button
          onClick={() => {
            set(initial)
            pick('')
            returnTo('')
            show(6)
            history.replaceState(null, '', '#history')
          }}
        >
          Reset
        </button>
      </div>
      <div className="hgrid">
        <div>
          <div className="hbar">
            <small role="status">{visible.length} matching checks</small>
            <a
              download="local-runs.json"
              href={
                'data:application/json;charset=utf-8,' +
                encodeURIComponent(JSON.stringify(report, null, 2))
              }
            >
              Export all ↓
            </a>
          </div>
          {!visible.length ? (
            <p>No checks match these filters. Reset to see all runs.</p>
          ) : (
            visible.slice(0, limit).map((e) => (
              <button
                key={ref(e)}
                className="hrow"
                aria-pressed={selectedEntry === e}
                onClick={() => go(e)}
              >
                <span>
                  {display(e.c)}
                  <small>
                    {e.run.started.slice(11, 16)} UTC · {e.run.id.slice(0, 8)} ·{' '}
                    {e.c.browser} ·{' '}
                    {e.c.report.startsWith('pair')
                      ? e.c.report
                      : 'rep ' + e.c.repetition}
                  </small>
                </span>
                <b className={e.c.outcome === 'Passed' ? '' : 'warn'}>
                  {e.c.outcome}
                </b>
              </button>
            ))
          )}
          {visible.length > limit && (
            <button className="hlink" onClick={() => show(limit + 8)}>
              Show more ↓
            </button>
          )}
        </div>
        {selectedEntry && (visible.length > 0 || selected) && (
          <div>
            {back && (
              <button
                className="hlink return-review"
                onClick={() => (location.hash = 'release/' + back)}
              >
                ← Return to release review
              </button>
            )}
            <Detail entry={selectedEntry} choose={go} />
          </div>
        )}
      </div>
    </section>
  )
}
