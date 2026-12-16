import { useEffect, useState, useLayoutEffect } from 'react'
import bundle from './investigations.json'

type Case = (typeof bundle.cases)[number]
type Claim = Case['claims'][number]
type Source = keyof Case['source']
const cases = bundle.cases
const tools: Record<string, string> = {
  get_run: 'Instruction',
  get_events: 'Timeline',
  get_orders: 'Orders',
  get_executions: 'Fills',
  get_assertion: 'Test',
}
const pretty: Record<string, string> = {
  timeline: 'Timeline',
  finding: 'Finding',
  impact: 'Exposure',
  title: 'Report title',
  next: 'Next check',
  decision: 'Release advice',
}
const titles: Record<string, string> = {
  timeline: 'When did it happen?',
  finding: 'What did the server accept?',
  impact: 'How much is still exposed?',
  title: 'What belongs in the title?',
  next: 'Which ID should the test expect?',
  decision: 'Would I clear the path?',
}
const status = 'Revised wording approved by Paata'
const summary = (r: Case) =>
  r.key === 'A'
    ? 'The retry created a second order. One order filled and the other stayed open.'
    : 'The browser timed out. I need the order history to tell whether the server accepted the request.'
const route = (key: string, index: number) => '#ai/' + key + '/' + index
const json = (x: unknown) => JSON.stringify(x, null, 2)
const url = (type: string, s: string) =>
  'data:' + type + ';charset=utf-8,' + encodeURIComponent(s)
function valid(r: Case) {
  return (
    ['A', 'B'].includes(r.key) &&
    r.review === 'Approved by Paata' &&
    r.claims?.length === 6 &&
    r.calls?.length === 5 &&
    Object.keys(tools).every(
      (t) =>
        r.calls.some((call) => call.name === t) &&
        r.source?.[t as Source] != null,
    ) &&
    r.claims.every(
      (c) =>
        c.links?.length &&
        c.revised &&
        c.links.every(
          (n) => Object.hasOwn(tools, n) && Object.hasOwn(r.source, n),
        ),
    )
  )
}
function report(r: Case) {
  return (
    [
      '# ' + r.label + ' · ' + r.origin,
      'Fictional simulator · Claude Code investigation · Codex verification',
      status,
      ...r.claims.map((c) =>
        [
          '## ' + pretty[c.field],
          c.revised,
          'Review note · ' + c.reason,
          'Sources · ' + c.links.join(', '),
        ].join('\n\n'),
      ),
      '## Evidence packet',
      '```json\n' + json(r.source) + '\n```',
      'SHA-256 · ' + r.packetHash,
    ].join('\n\n') + '\n'
  )
}
function Evidence({ r, c }: { r: Case; c: Claim }) {
  const refs = c.links
  const [open, choose] = useState(refs[0])
  const source = r.source[open as Source]
  const missing = 'available' in source && source.available === false
  return (
    <div className="aiSource">
      <div role="group" aria-label="Claim sources">
        {refs.map((name) => (
          <button
            key={name}
            onClick={() => choose(name)}
            aria-pressed={name === open}
          >
            {tools[name]}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        <code>{open}()</code>
        {missing ? (
          <p className="unknown">
            Unavailable in this packet. No count can be inferred.
          </p>
        ) : (
          <pre tabIndex={0}>{json(source)}</pre>
        )}
      </div>
    </div>
  )
}
function Trace({ r }: { r: Case }) {
  const [active, set] = useState(0)
  const name = r.calls[active].name
  return (
    <details className="aiTrace">
      <summary>Inspect the five MCP calls</summary>
      <p>Recorded tool order · Fictional simulator</p>
      <div className="aiTools">
        {r.calls.map((item, i) => (
          <button
            key={item.name}
            aria-pressed={active === i}
            onClick={() => set(i)}
          >
            {i + 1}　{item.name}
          </button>
        ))}
      </div>
      <pre tabIndex={0}>{json(r.source[name as Source])}</pre>
      <p>
        Each call had an empty argument object. The host selected one packet
        before the session. The model couldn’t select another run.
      </p>
      <code>Response SHA-256 · {r.calls[active].digest}</code>
      <code>Packet SHA-256 · {r.packetHash}</code>
    </details>
  )
}
function InvestigationDetail({
  r,
  idx,
  choose,
}: {
  r: Case
  idx: number
  choose: (key: string, index: number) => void
}) {
  const c = r.claims[idx]
  if (!valid(r) || !c)
    return (
      <p role="alert">
        Incomplete evidence. Review and downloads withheld until the missing
        reference is restored.
      </p>
    )
  const title =
    c.field === 'next' && r.key === 'B'
      ? 'What would resolve this?'
      : titles[c.field]
  return (
    <>
      <div className="aiClaims" role="group" aria-label="Review sections">
        {r.claims.map((item, i) => (
          <button
            key={item.field}
            aria-pressed={idx === i}
            onClick={() => choose(r.key, i)}
          >
            {pretty[item.field]}
          </button>
        ))}
      </div>
      <div className="aiSplit">
        <article>
          <small>Evidence　/　{r.label}</small>
          <h3>{title}</h3>
          <blockquote className="aiSuggested">{c.revised}</blockquote>
        </article>
        <article className="aiCheck">
          <small>Codex　/　Verification</small>
          <h3>
            {c.field === 'next' && r.key === 'A'
              ? 'Compare IDs within each run.'
              : c.field === 'finding' && r.key === 'B'
                ? 'Was the order accepted?'
                : 'Why this wording?'}
          </h3>
          <p>{c.reason}</p>
          <strong>
            {idx === 5 ? 'What I would check next' : 'My release decision'}
          </strong>
          <p>{r.claims[idx === 5 ? 4 : 5].revised}</p>
          <p className="aiFine">{status}</p>
          <div className="aiStep">
            <button onClick={() => choose(r.key, (idx + 5) % 6)}>
              ← Previous
            </button>
            <span>{idx + 1} / 6</span>
            <button onClick={() => choose(r.key, (idx + 1) % 6)}>
              Next claim →
            </button>
          </div>
        </article>
        <div className="aiRecords">
          <p className="aiFine">Inspect a supporting record</p>
          <Evidence key={r.key + idx} r={r} c={c} />
        </div>
      </div>
      <Trace key={r.key} r={r} />
      <details className="aiReport" key={'report' + r.key}>
        <summary>Read the six reviewed conclusions</summary>
        <p>
          {r.origin} · {status}
        </p>
        {r.claims.map((item) => (
          <div key={item.field}>
            <h4>{pretty[item.field]}</h4>
            <p>{item.revised}</p>
          </div>
        ))}
        <p>{summary(r)}</p>
      </details>
      <div className="aiBar aiFiles">
        <a
          download={'Investigation-' + r.key + '.md'}
          href={url('text/markdown', report(r))}
        >
          Investigation · MD ↓
        </a>
        <a
          download={'Sources-' + r.key + '.json'}
          href={url(
            'application/json',
            json({
              version: 2,
              review: r.review,
              origin: r.origin,
              hash: r.packetHash,
              tools: r.calls,
              source: r.source,
              claims: r.claims.map((x) => ({
                field: x.field,
                verification: x.links,
              })),
            }),
          )}
        >
          Evidence index · JSON ↓
        </a>
      </div>
    </>
  )
}
export function AIReview({
  standalone = false,
}: { standalone?: boolean } = {}) {
  const parent = standalone ? '../index.html' : ''
  const [unavailable, markUnavailable] = useState(false)
  const [selection, set] = useState<[string, number]>(['A', 4])
  useEffect(() => {
    function sync() {
      const parts = /^#ai\/([A-J])\/([0-5])$/.exec(location.hash)
      markUnavailable(false)
      if (!parts) return
      if (!cases.some((x) => x.key === parts[1])) {
        markUnavailable(true)
        history.replaceState(null, '', route('A', 4))
        set(['A', 4])
        return
      }
      set([parts[1], Number(parts[2])])
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  function choose(key: string, index: number) {
    markUnavailable(false)
    const hash = route(key, index)
    if (location.hash !== hash) history.pushState(null, '', hash)
    set([key, index])
  }
  const [key, idx] = selection
  useLayoutEffect(() => {
    if (location.hash !== route(key, idx)) return
    document
      .querySelector<HTMLElement>('.aiClaims button[aria-pressed=true]')
      ?.focus({ preventScroll: true })
    document.querySelector('.aiState')?.scrollIntoView({ block: 'start' })
  }, [selection])
  const r = cases.find((x) => x.key === key)!
  return (
    <section className="aiReview" id="ai" aria-labelledby="aiTitle">
      <div className="aiBar">
        <small>
          {standalone ? 'A17　/　AI investigation' : '05　/　AI investigation'}
        </small>
        <a href={parent + '#test'}>← Inspect the test</a>
      </div>
      {standalone ? (
        <h1 id="aiTitle">
          Can I trust <i>this draft?</i>
        </h1>
      ) : (
        <h2 id="aiTitle">
          Can I trust <i>the draft?</i>
        </h2>
      )}
      <p className="aiIntro">
        {standalone
          ? 'Claude Code proposed a fixed order ID for the retest. Codex checked that assumption. Compare my reviewed conclusions with and without the order history.'
          : 'Claude Code investigated a lost confirmation. Codex checked each claim against the evidence. Try the same question without order history.'}
      </p>
      <div className="aiModes" role="group" aria-label="Evidence available">
        {cases.map((item) => (
          <button
            key={item.key}
            aria-pressed={item.key === key}
            onClick={() => choose(item.key, idx)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="aiState">
        <small>
          {r.label}　/　{r.origin}
        </small>
        <span>Recorded replay · Offline</span>
      </div>
      {unavailable && (
        <p role="status" className="aiNotice">
          That example is unavailable in this edition. Showing the reviewed
          retest.
        </p>
      )}
      {r.key === 'B' && (
        <p className="aiNotice">
          This exercise uses the same first submission. I withheld order history
          and later events to test what the timeout alone could establish.
        </p>
      )}
      <InvestigationDetail r={r} idx={idx} choose={choose} />
      <details className="aiScore">
        <summary>What did I change in the draft?</summary>
        <p>
          {r.key === 'A'
            ? 'The draft expected O-301 on the next run. I compare the retry with the first ID accepted in that run. Otherwise a correct retry could fail just because the test data changed.'
            : 'I left the server outcome unresolved. I would check the order history in the same account and run before retrying.'}
        </p>
        <p>
          These two examples show six reviewed conclusions each. The second uses
          the same timeout with the later records withheld. Neither adds a test
          to the product history.
        </p>
        <button
          onClick={() => (r.key === 'A' ? choose('B', 1) : choose('A', 4))}
        >
          {r.key === 'A'
            ? 'See what the timeout proves →'
            : 'Inspect the retest →'}
        </button>
      </details>
      <div className="aiBar">
        <a href={parent + '#release'}>Release decision ↑</a>
        <a href={parent + '#history'}>Test history ↑</a>
      </div>
    </section>
  )
}
