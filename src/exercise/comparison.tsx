import { useState, useEffect, useRef } from 'react'
import { labels, type SavedRun, type Connection } from './archive'
import { compare, summary, dimensions, matches } from './compare'
import type { Evidence } from './observations'
import './comparison.css'

type Props = {
  archiveOnly: boolean
  runs: SavedRun[]
  current: SavedRun
  data: Evidence
  read: (c: Connection, signal?: AbortSignal) => Promise<Evidence>
  close: () => void
  details: (run: SavedRun, data: Evidence) => React.ReactNode
}
export function Comparison(props: Props) {
  const { current, runs } = props
  const [id, setId] = useState(
    () => (runs.find((r) => matches(r.log, current.log)) ?? runs[0]).conn.run,
  )
  const previous = runs.find((r) => r.conn.run === id)!
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <section className="comparison">
      <div className="compareNav">
        <button onClick={props.close}>← Current inspection</button>
        <span>Read only · This tab</span>
      </div>
      <h1 ref={heading} tabIndex={-1}>
        {props.archiveOnly ? 'Previous' : 'Compare'} <em>runs.</em>
      </h1>
      <label className="prior">
        Previous run
        <select value={id} onChange={(e) => setId(e.target.value)}>
          {runs.map(({ conn, log }) => (
            <option key={conn.run} value={conn.run}>
              {labels[conn.scenario]} · {conn.run.slice(0, 8)} ·{' '}
              {log.attempts[0].ticket.side} {log.attempts[0].ticket.quantity}
            </option>
          ))}
        </select>
      </label>
      <Pair key={id} {...props} previous={previous} />
    </section>
  )
}
function Pair({
  archiveOnly,
  previous,
  current,
  data,
  read,
  details,
  close,
}: Props & { previous: SavedRun }) {
  const [old, setOld] = useState<Evidence>()
  const [failed, setFailed] = useState(false)
  const [attempt, reload] = useState(0)
  const [open, toggle] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(8000),
    ])
    read(previous.conn, signal).then(
      (d) => {
        if (!controller.signal.aborted) setOld(d)
      },
      () => {
        if (!controller.signal.aborted) setFailed(true)
      },
    )
    return () => controller.abort()
  }, [attempt, read, previous.conn.run])
  if (failed)
    return (
      <p role="alert">
        Previous evidence unavailable.{' '}
        <button
          onClick={() => {
            setFailed(false)
            reload(attempt + 1)
          }}
        >
          Try again
        </button>
      </p>
    )
  if (!old) return <p role="status">Reading archived evidence…</p>
  if (archiveOnly)
    return (
      <section className="archived">
        <strong>
          Archived · {labels[previous.conn.scenario]} · {old.run.slice(0, 8)} ·
          Read only
        </strong>
        {details(previous, old)}
      </section>
    )
  const left = summary(previous, old),
    right = summary(current, data)
  const result = compare(left, right)
  return (
    <>
      <div className="contrast" aria-live="polite">
        <h2>{result.title}</h2>
        <p>{result.lead}</p>
      </div>
      <div className="matrix" role="table" aria-label="Run comparison">
        <div role="row" className="matrixHead">
          <span role="columnheader">Evidence</span>
          {[previous, current].map(({ conn }, i) => (
            <div role="columnheader" key={conn.run}>
              <small>
                {i ? 'Current' : 'Archived'} · 
                <code title={conn.run}>{conn.run.slice(0, 8)}</code>
              </small>
              <b>{labels[conn.scenario]}</b>
            </div>
          ))}
        </div>
        {dimensions.map((label, i) => (
          <div
            role="row"
            key={label}
            className={i === result.index ? 'divergence' : ''}
          >
            <span role="rowheader">
              {label}
              {i === result.index && <small>First difference</small>}
            </span>
            {[left, right].map(({ values, report }, n) => (
              <span
                role="cell"
                key={n}
                className={
                  i === 9
                    ? report.hold
                      ? 'blocked'
                      : report.verdict === 'Retry case passed'
                        ? 'passed'
                        : ''
                    : i === 7 && report.open
                      ? 'blocked'
                      : ''
                }
              >
                {values[i]}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="matrixNote">
        Order IDs belong to their own run. Read and timeout times are measured
        from each submission.
      </p>
      <div className="pairLinks">
        <button aria-expanded={open} onClick={() => toggle(!open)}>
          {open ? 'Hide archived evidence ↑' : 'Inspect archived run ↓'}
        </button>
        <button onClick={close}>Inspect current run →</button>
      </div>
      {open && (
        <section className="archived">
          <strong>
            Archived · {labels[previous.conn.scenario]} · {old.run.slice(0, 8)}{' '}
            · Read only
          </strong>
          {details(previous, old)}
        </section>
      )}
    </>
  )
}
