import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  quantityError,
  signed,
  units,
  views,
  type Side,
  type View,
} from '../desk/preview'
import { Icon, Records, time, type Order, type Snapshot } from '../lab/records'
import '../desk/desk.css'
import '../lab/lab.css'
import './exercise.css'
import { Inspection } from './inspection'
import {
  begin,
  recordReceipt,
  recordLookup,
  type Evidence,
} from './observations'

import { labels, archive, type Scenario, type Connection } from './archive'
type Phase = 'draft' | 'missing' | 'uncertain' | 'receipt' | 'found'
type Saved = {
  conn: Connection
  side: Side
  amount: string
  sent: boolean
  selected?: number
}
const storage = 'exercise.current'
class Failure extends Error {}
class Rejection extends Failure {}
async function request<T>(
  c: Connection | null,
  path: string,
  body?: object,
  signal = AbortSignal.timeout(8000),
  attempt?: ReturnType<typeof begin>,
): Promise<T> {
  const response = await fetch(
    c ? '/api/' + c.scenario + '/runs/' + c.run + '/' + path : '/api/exercises',
    {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(attempt ? { 'X-Attempt-Id': attempt.id } : {}),
        ...(c ? { 'X-Demo-Session': c.token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    },
  )
  attempt?.respond(response.status)
  const data = await response.json()
  if (path === 'orders' && response.status === 422)
    throw new Rejection(data.error)
  if (!response.ok) throw new Failure(data.error)
  return data
}
let latest: Snapshot | undefined
async function read(c: Connection) {
  const next = await request<Snapshot>(c, 'snapshot')
  if (next.run !== c.run) throw new Failure('Wrong run')
  if (latest?.run === c.run && latest.revision > next.revision) return latest
  latest = next
  return next
}
const lookup = (c: Connection) =>
  request<{ orders: Order[] }>(c, 'orders?reference=' + c.reference)
async function inspect(c: Connection, signal?: AbortSignal) {
  const d = await request<Evidence>(c, 'inspection', undefined, signal)
  if (d.run !== c.run || d.scenario !== c.scenario || d.account !== 'A')
    throw Error('Mismatched evidence')
  return d
}
function Desk() {
  const [inspecting, setInspecting] = useState(false)
  function switchView(on: boolean) {
    setInspecting(on)
    window.scrollTo(0, 0)
  }
  const [conn, setConn] = useState<Connection>()
  const [data, setData] = useState<Snapshot>()
  const [side, setSide] = useState<Side>('Buy')
  const [amount, setAmount] = useState('100')
  const [phase, setPhase] = useState<Phase>('draft')
  const [focused, setFocused] = useState<Order>()
  const [requestId, setRequestId] = useState('')
  const [view, setView] = useState<View>('Activity')
  const [task, setTask] = useState('Connecting')
  const [message, setMessage] = useState('')
  const [rejected, setRejected] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [stale, setStale] = useState(false)
  const [zero, setZero] = useState(false)
  const lock = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (phase === 'receipt' && conn && requestId && focused)
      recordReceipt(conn, requestId, focused.id)
  }, [phase, conn, requestId, focused])
  const busy = !!task
  const draft = phase === 'draft'
  const unknown = phase === 'missing' || phase === 'uncertain'
  const sending = task === 'Submitting' || task === 'Retrying'
  const reference = conn?.reference || 'A17'
  const matches = data?.orders.filter((o) => o.reference === reference) ?? []
  const err = quantityError(amount)
  function save(
    c: Connection,
    sent: boolean,
    selected?: number,
    terms = { side, amount },
  ) {
    sessionStorage.setItem(
      storage,
      JSON.stringify({ conn: c, ...terms, sent, selected }),
    )
  }
  async function perform(label: string, fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setTask(label)
    setMessage('')
    try {
      await fn()
      setStale(false)
    } catch (e) {
      setStale(true)
      setMessage(
        e instanceof Failure
          ? e.message + '.'
          : 'Could not verify the latest records. Check the connection and refresh.',
      )
    } finally {
      lock.current = false
      setTask('')
    }
  }
  async function start(
    scenario: Scenario,
    previous?: Connection,
    terms: { side: Side; amount: string } = { side: 'Buy', amount: '100' },
  ) {
    await perform('Starting run', async () => {
      if (previous) {
        await request(previous, 'finish', {})
        if (phase === 'receipt' || phase === 'found') archive(previous)
        sessionStorage.removeItem(storage)
        setData(undefined)
        setConn(undefined)
      }
      const c = await request<Connection>(null, '', { account: 'A', scenario })
      save(c, false, undefined, terms)
      const snap = await read(c)
      setConn(c)
      setData(snap)
      setSide(terms.side)
      setAmount(terms.amount)
      setRejected(false)
      setInvalid(false)
      setZero(false)
      setPhase('draft')
      setFocused(undefined)
      setRequestId('')
      setView('Activity')
    })
  }
  function show(c: Connection, o: Order, kind: 'receipt' | 'found') {
    setSide(o.side)
    setAmount(String(o.quantity))
    setFocused(o)
    setPhase(kind)
    setView('Orders')
    setZero(false)
    save(c, true, o.id, { side: o.side, amount: String(o.quantity) })
  }
  async function resolve(c: Connection, id?: number, label = 'Status lookup') {
    const result = await lookup(c)
    recordLookup(
      c,
      label,
      result.orders.map((o) => o.id),
    )
    const snap = await read(c)
    setData(snap)
    const candidates = snap.orders.filter((o) => o.reference === c.reference)
    if (!result.orders.length || !candidates.length) {
      setZero(true)
      setPhase('uncertain')
      setFocused(undefined)
      return
    }
    const selected = candidates.find((o) => o.id === id) ?? candidates[0]
    show(c, selected, 'found')
  }
  function connect() {
    const saved = sessionStorage.getItem(storage)
    if (!saved) return start('defect')
    return perform('Connecting', async () => {
      const state: Saved = JSON.parse(saved)
      setConn(state.conn)
      setSide(state.side)
      setAmount(state.amount)
      if (state.sent)
        await resolve(state.conn, state.selected, 'Reconnect lookup')
      else {
        const snap = await read(state.conn)
        setData(snap)
        if (snap.orders.length) show(state.conn, snap.orders[0], 'found')
        else setPhase('draft')
      }
    })
  }
  useEffect(() => {
    void connect()
  }, [])
  async function check(refresh = false, id?: number) {
    if (!conn) return
    await perform(refresh ? 'Refreshing' : 'Checking status', async () => {
      if (refresh && draft) {
        const snap = await read(conn)
        setData(snap)
        if (snap.orders.length) show(conn, snap.orders[0], 'found')
      } else
        await resolve(
          conn,
          id ?? focused?.id,
          refresh ? 'Refresh lookup' : id ? 'Order lookup' : 'Status lookup',
        )
    })
  }
  async function send(retry = false) {
    if (!conn || busy || stale || (retry ? phase !== 'missing' : !draft)) return
    if (err) {
      setInvalid(true)
      input.current?.focus()
      return
    }
    await perform(retry ? 'Retrying' : 'Submitting', async () => {
      setRejected(false)
      save(conn, true)
      setPhase('uncertain')
      setZero(false)
      const ticket = {
        reference,
        side,
        quantity: Number(amount),
        instrument: 'SIM-A',
        kind: 'Market',
      }
      const attempt = begin(conn, ticket, retry, (signal) =>
        inspect(conn, signal),
      )
      const deadline = attempt.signal
      let result: { order: Order; requestId: string }
      try {
        result = await request(conn, 'orders', ticket, deadline, attempt)
        attempt.finish(result.requestId)
      } catch (e) {
        attempt.finish()
        if (e instanceof Rejection) {
          setRejected(true)
          setPhase('draft')
          save(conn, false)
          setData(await read(conn))
          return
        }
        // WebKit rejects fetch with AbortError even when the deadline fired.
        if (
          !retry &&
          deadline.aborted &&
          deadline.reason?.name === 'TimeoutError'
        ) {
          setPhase('missing')
          return
        }
        throw e
      }
      setRequestId(result.requestId)
      show(conn, result.order, 'receipt')
      setData(await read(conn))
    })
    heading.current?.focus({ preventScroll: true })
  }
  const title =
    rejected && draft && !sending
      ? 'Order rejected'
      : sending
        ? task + '…'
        : phase === 'missing'
          ? 'Confirmation missing'
          : unknown
            ? 'Status unresolved'
            : draft
              ? err
                ? 'Check quantity'
                : 'Ready to submit'
              : phase === 'found'
                ? 'Order found'
                : focused?.state === 'Filled'
                  ? 'Order confirmed'
                  : 'Order accepted'
  const description =
    rejected && draft && !sending
      ? 'The server rejected this request. Review the order before submitting again.'
      : sending
        ? 'Waiting for the server to confirm your order.'
        : phase === 'missing'
          ? 'Your order may have gone through. Check its status before you retry.'
          : unknown
            ? zero
              ? 'No order is visible for ' +
                reference +
                ' yet. Check again before taking another action.'
              : 'Check the saved order before taking another action.'
            : draft
              ? err
                ? 'Use a whole number from 1 to 9,999 units.'
                : 'Submit once, then choose how to recover if the confirmation doesn’t arrive.'
              : (focused?.state === 'Accepted'
                  ? 'Pending · '
                  : focused?.state === 'Cancelled'
                    ? 'Cancelled · '
                    : '') +
                'Order O-' +
                focused?.id +
                ' · ' +
                focused?.quantity +
                ' accepted, ' +
                focused?.filled +
                ' filled, ' +
                (focused?.cancelled ? focused.cancelled + ' cancelled, ' : '') +
                focused?.outstanding +
                ' open.'
  return (
    <>
      <header>
        <div className="brand">
          <Icon name="brand" /> Order lab <span>Local simulation</span>
        </div>
        <nav className="labNav" aria-label="Order lab">
          <button aria-pressed={!inspecting} onClick={() => switchView(false)}>
            Trading desk
          </button>
          <button
            aria-pressed={inspecting}
            disabled={busy || !conn || !data}
            onClick={() => switchView(true)}
          >
            QA inspection
          </button>
        </nav>
        <span className="account">Account A</span>
      </header>
      {inspecting && conn && data ? (
        <Inspection
          scope={conn}
          key={conn.run}
          repeat={
            !busy && !stale && (phase === 'receipt' || phase === 'found')
              ? (mode) => {
                  switchView(false)
                  void start(mode, conn, { side, amount })
                }
              : undefined
          }
          read={inspect}
          back={() => switchView(false)}
          awaiting={phase === 'missing'}
        />
      ) : (
        <main>
          {message && (
            <div role="alert" className="offline">
              {message} {data && 'Last synced at ' + time(data.asOf) + '.'}
              <button disabled={busy} onClick={() => void connect()}>
                Reconnect
              </button>
              {!data && (
                <button disabled={busy} onClick={() => void start('defect')}>
                  Start fresh run
                </button>
              )}
            </div>
          )}
          {!data || !conn ? (
            <p className="empty" role="status">
              {task || 'Exercise unavailable'}
            </p>
          ) : (
            <>
              <div className="switcher">
                <div role="group" aria-label="Scenario" className="scenarios">
                  {(Object.keys(labels) as Scenario[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={key === conn.scenario}
                      disabled={busy || unknown || key === conn.scenario}
                      title={
                        unknown ? 'Finish recovery first' : 'Start a fresh run'
                      }
                      onClick={() => void start(key, conn)}
                    >
                      {labels[key]}
                    </button>
                  ))}
                </div>
                <div className="run">
                  <code title={conn.run}>Run {conn.run.slice(0, 8)}</code>
                  <button
                    disabled={busy}
                    onClick={() => void start(conn.scenario, conn)}
                  >
                    <Icon name="refresh" />
                    New run
                  </button>
                </div>
              </div>
              <form
                className="spread"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault()
                  void send()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.repeat) e.preventDefault()
                }}
              >
                <section aria-labelledby="ticket-title">
                  <div className="ticketHead">
                    <div className="eyebrow">
                      <Icon name="sheet" />
                      Order details
                    </div>
                    {draft && (
                      <div
                        role="group"
                        className="sides"
                        aria-label="Order side"
                      >
                        {(['Buy', 'Sell'] as const).map((v) => (
                          <button
                            key={v}
                            disabled={busy || stale}
                            type="button"
                            aria-pressed={side === v}
                            onClick={() => setSide(v)}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <h1 id="ticket-title">
                    <em>{side}</em> SIM-A
                  </h1>
                  <dl>
                    <div>
                      <dt>Order type</dt>
                      <dd>Market</dd>
                    </div>
                    <div>
                      <dt>
                        {draft ? (
                          <label htmlFor="amount">Quantity</label>
                        ) : (
                          'Quantity'
                        )}
                      </dt>
                      <dd>
                        {draft ? (
                          <>
                            <div className="amount">
                              <input
                                id="amount"
                                ref={input}
                                inputMode="numeric"
                                required
                                autoComplete="off"
                                disabled={busy || stale}
                                aria-invalid={invalid && !!err}
                                aria-describedby={
                                  invalid && err ? 'qty-error' : undefined
                                }
                                value={amount}
                                onChange={(e) => {
                                  setAmount(e.target.value)
                                  setInvalid(true)
                                }}
                              />{' '}
                              units
                            </div>
                            {invalid && err && (
                              <div
                                className="warning"
                                role="alert"
                                id="qty-error"
                              >
                                {err}
                              </div>
                            )}
                          </>
                        ) : (
                          units(Number(amount))
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Client reference</dt>
                      <dd>
                        <code>{reference}</code>
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="status" aria-labelledby="outcome">
                  <div aria-live="polite">
                    <div
                      className={
                        'eyebrow ' +
                        (stale || (unknown && !sending)
                          ? 'warning'
                          : draft || sending
                            ? ''
                            : 'ok')
                      }
                    >
                      <Icon
                        name={
                          unknown || stale
                            ? 'clock'
                            : draft
                              ? 'preview'
                              : 'done'
                        }
                      />
                      {sending
                        ? 'Sending order'
                        : stale
                          ? 'Last saved view'
                          : phase === 'missing'
                            ? 'No response in 3 seconds'
                            : unknown
                              ? 'Status unknown'
                              : draft
                                ? 'Order preview'
                                : (phase === 'receipt'
                                    ? requestId + ' · '
                                    : '') +
                                  focused?.state +
                                  ' · ' +
                                  time(focused!.accepted_at)}
                    </div>
                    <h2 id="outcome" ref={heading} tabIndex={-1}>
                      {title}
                    </h2>
                    <p>{description}</p>
                  </div>
                  <div
                    key={phase}
                    className="actions"
                    onClickCapture={(e) => {
                      if (e.detail > 1) {
                        e.preventDefault()
                        e.stopPropagation()
                      }
                    }}
                  >
                    {draft ? (
                      <button
                        disabled={busy || stale}
                        onClick={(e) => {
                          if (e.detail > 1) e.preventDefault()
                        }}
                        type="submit"
                        className="primary"
                      >
                        Submit order <Icon name="arrow" />
                      </button>
                    ) : (
                      !sending && (
                        <>
                          <button
                            disabled={busy}
                            type="button"
                            className={unknown ? 'primary' : ''}
                            onClick={() => void check()}
                          >
                            Check status {unknown && <Icon name="arrow" />}
                          </button>
                          {phase === 'missing' && (
                            <button
                              disabled={busy || stale}
                              type="button"
                              onClick={() => void send(true)}
                            >
                              Retry order
                            </button>
                          )}
                          {!unknown && (
                            <button
                              type="button"
                              className="link"
                              disabled={busy}
                              onClick={() => setView('Position')}
                            >
                              View position ↓
                            </button>
                          )}
                        </>
                      )
                    )}
                  </div>
                  {!draft && !busy && (
                    <button
                      type="button"
                      className="inspectLink"
                      onClick={() => switchView(true)}
                    >
                      Inspect QA evidence <Icon name="arrow" />
                    </button>
                  )}
                </section>
              </form>
              <section className="records" aria-label="Account records">
                <div className="toolbar">
                  <div
                    className="views"
                    role="group"
                    aria-label="Account records"
                  >
                    {views.map((v) => (
                      <button
                        key={v}
                        aria-pressed={v === view}
                        onClick={() => setView(v)}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <div className="refresh">
                    <span role="status">
                      {task
                        ? task + '…'
                        : (stale || unknown ? 'Last synced · ' : 'As of ') +
                          time(data.asOf)}
                    </span>
                    <button onClick={() => void check(true)} disabled={busy}>
                      <Icon name="refresh" />
                      Refresh
                    </button>
                  </div>
                </div>
                {!unknown && !draft && (
                  <div className="summary">
                    <span className={matches.length > 1 ? 'warning' : ''}>
                      {matches.length === 2
                        ? 'Two orders found for ' + reference
                        : matches.length + ' order for ' + reference}
                    </span>
                    <span>
                      Filled <b>{data.position.gross}</b>
                    </span>
                    <span>
                      Open{' '}
                      <b
                        className={Number(data.position.open) ? 'warning' : ''}
                      >
                        {data.position.open}
                      </b>
                    </span>
                    <span>
                      Net position <b>{signed(Number(data.position.net))}</b>
                    </span>
                  </div>
                )}
                <Records
                  data={data}
                  view={view}
                  inspect={(_, id) => void check(false, id)}
                  locked={busy || stale}
                />
              </section>
            </>
          )}
        </main>
      )}
      <footer>
        <span>Simulated orders · Saved locally in PostgreSQL</span>
        <span>Each scenario starts a fresh run.</span>
      </footer>
    </>
  )
}
createRoot(document.getElementById('desk')!).render(<Desk />)
