import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  quantityError,
  signed,
  units,
  views,
  type Account,
  type Side,
  type View,
} from '../desk/preview'
import '../desk/desk.css'
import './lab.css'

import { Icon, Records, time, type Order, type Snapshot } from './records'
type Connection = { account: Account; run: string; token: string }
class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
async function request<T>(
  path: string,
  c?: Connection,
  body?: object,
): Promise<T> {
  const res = await fetch(
    c ? '/api/runs/' + c.run + '/' + path : '/api/demo/sessions',
    {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(c ? { 'X-Demo-Session': c.token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    },
  )
  const response = await res.json()
  if (!res.ok) throw new Failure(res.status, response.error)
  return response
}
const getDraft = (c: Connection) =>
  request<{ reference: string }>('drafts', c, {})
const read = (c: Connection) => request<Snapshot>('snapshot', c)
const lookup = (c: Connection, ref: string) =>
  request<{ orders: Order[] }>('orders?reference=' + encodeURIComponent(ref), c)
const pendingKey = (a: Account) => 'lab.pending.' + a
function Desk() {
  const [account, setAccount] = useState<Account>(() =>
    sessionStorage.getItem('lab.account') === 'B' ? 'B' : 'A',
  )
  const [conn, setConn] = useState<Connection>()
  const [data, setData] = useState<Snapshot>()
  const [side, setSide] = useState<Side>('Buy')
  const [amount, setAmount] = useState('100')
  const [reference, setReference] = useState('')
  const [mode, setMode] = useState<'draft' | 'receipt' | 'uncertain'>('draft')
  const [view, setView] = useState<View>('Activity')
  const [task, setTask] = useState('Connecting')
  const [message, setMessage] = useState('')
  const [stale, setStale] = useState(false)
  const [checked, setChecked] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [opening, setOpening] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const lock = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const busy = !!task
  const focused = data?.orders.find((o) => o.reference === reference)
  const draft = mode === 'draft'
  const err = quantityError(amount)
  function receipt(o: Order, inspected: boolean) {
    setReference(o.reference)
    setSide(o.side)
    setAmount(String(o.quantity))
    setMode('receipt')
    setChecked(inspected)
  }
  function ready(ref: string) {
    setReference(ref)
    setMode('draft')
    setChecked(false)
    setInvalid(false)
  }
  async function perform(label: string, fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setTask(label)
    setMessage('')
    setResetting(false)
    try {
      await fn()
      setStale(false)
    } catch (e) {
      setStale(true)
      setMessage(
        e instanceof Failure && e.status === 409
          ? 'The run or order changed. Reconnect to review the current records.'
          : e instanceof Failure && e.status === 422
            ? 'This ticket was rejected. Reconnect for a new draft.'
            : 'Could not verify the latest records. Reconnect to check the saved state.',
      )
    } finally {
      setTask('')
      lock.current = false
    }
  }
  async function load(a: Account) {
    await perform('Connecting', async () => {
      const switching = a !== account
      if (switching) {
        setData(undefined)
        setConn(undefined)
        setReference('')
        setMode('draft')
        setAmount('100')
        setSide('Buy')
        setStale(false)
      }
      setAccount(a)
      sessionStorage.setItem('lab.account', a)
      setView('Activity')
      const c = await request<Connection>('', undefined, { account: a })
      const key = pendingKey(a)
      const pending = sessionStorage.getItem(key)
      // An interrupted submission is only looked up. Never resubmit on mount.
      const ref = pending?.startsWith(c.run + '/')
        ? pending.slice(c.run.length + 1)
        : ''
      const found = ref ? (await lookup(c, ref)).orders[0] : undefined
      const snapshot = await read(c)
      const current =
        found ??
        (ref
          ? snapshot.orders.find((o) => o.reference === ref)
          : snapshot.orders[0])
      if (current) receipt(current, !!ref)
      else {
        const d = await getDraft(c)
        ready(d.reference)
        setAmount('100')
        setSide('Buy')
      }
      if (ref && !current)
        setMessage(
          'No saved order found for ' +
            ref +
            '. Review the activity before submitting a new ticket.',
        )
      sessionStorage.removeItem(key)
      setConn(c)
      setData(snapshot)
    })
  }
  useEffect(() => {
    void load(account)
  }, [])
  useEffect(() => {
    if (!opening) return
    const t = setTimeout(() => setOpening(false), 650)
    return () => clearTimeout(t)
  }, [opening])
  async function refresh() {
    if (!conn) return
    await perform('Refreshing', async () => setData(await read(conn)))
  }
  async function inspect(ref: string) {
    if (!conn) return
    await perform('Checking status', async () => {
      const result = await lookup(conn, ref)
      const snap = await read(conn)
      setData(snap)
      const match = snap.orders.find((o) => o.reference === ref)
      if (result.orders.length && match) {
        receipt(match, true)
        sessionStorage.removeItem(pendingKey(account))
      } else {
        setMessage(
          'No saved order found for ' +
            ref +
            '. Reconnect to review the active run.',
        )
        setMode('uncertain')
      }
    })
  }
  async function startNew(clear = false) {
    if (!conn) return
    await perform(clear ? 'Resetting' : 'Opening draft', async () => {
      const c = clear
        ? { ...conn, ...(await request<{ run: string }>('reset', conn, {})) }
        : conn
      const d = await getDraft(c)
      const snapshot = await read(c)
      if (clear) {
        setSide('Buy')
        setAmount('100')
        sessionStorage.removeItem(pendingKey(account))
      }
      setConn(c)
      setData(snapshot)
      setView('Activity')
      ready(d.reference)
      setOpening(!clear)
      requestAnimationFrame(() => input.current?.focus())
    })
  }
  async function send() {
    if (!conn || !draft || busy || opening || stale) return
    if (err) {
      setInvalid(true)
      input.current?.focus()
      return
    }
    await perform('Submitting', async () => {
      const key = pendingKey(account)
      sessionStorage.setItem(key, conn.run + '/' + reference)
      setMode('uncertain')
      const result = await request<{ order: Order }>('orders', conn, {
        reference,
        side,
        quantity: Number(amount),
        instrument: 'SIM-A',
        kind: 'Market',
      })
      receipt(result.order, false)
      const fresh = await read(conn)
      setData(fresh)
      setView('Activity')
      sessionStorage.removeItem(key)
      requestAnimationFrame(() =>
        heading.current?.focus({ preventScroll: true }),
      )
    })
  }
  const unresolved = mode === 'uncertain' || (mode === 'receipt' && !focused)
  const title =
    stale && draft
      ? 'Refresh required'
      : task === 'Submitting'
        ? 'Submitting…'
        : unresolved
          ? 'Unconfirmed'
          : draft
            ? err
              ? 'Check quantity'
              : 'Ready to submit'
            : checked
              ? 'Order found'
              : focused?.state === 'Filled'
                ? 'Order confirmed'
                : 'Order accepted'
  const net = Number(data?.position.net)
  const projected = net + (side === 'Buy' ? 1 : -1) * Number(amount)
  const description = unresolved
    ? 'Check the saved order before taking another action.'
    : draft
      ? err
        ? 'Use a whole number from 1 to 9,999 units.'
        : (side === 'Buy' ? 'Buying ' : 'Selling ') +
          units(Number(amount)) +
          ' of SIM-A at market would move your position from ' +
          signed(net) +
          ' to ' +
          signed(projected) +
          ' units.'
      : 'Order O-' +
        focused?.id +
        ' · ' +
        focused?.quantity +
        ' accepted, ' +
        focused?.filled +
        ' filled, ' +
        focused?.outstanding +
        ' open.'
  return (
    <>
      <header>
        <div className="brand">
          <Icon name="brand" />
          Order lab <span>Local simulation</span>
        </div>
        <span className="deskLabel">Trading desk</span>
        <select
          value={account}
          aria-label="Simulated account"
          disabled={busy}
          onChange={(e) => void load(e.target.value as Account)}
        >
          <option value="A">Account A</option>
          <option value="B">Account B</option>
        </select>
      </header>
      <main>
        {message && (
          <div className="offline" role="alert">
            {message}
            {data && stale && ' Last synced at ' + time(data.asOf) + '.'}{' '}
            <button onClick={() => void load(account)} disabled={busy}>
              Reconnect
            </button>
          </div>
        )}
        {!data || task === 'Resetting' ? (
          <p className="empty" role="status">
            {task ? task + '…' : 'Account unavailable'}
          </p>
        ) : (
          <>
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
                    <div role="group" className="sides" aria-label="Order side">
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
                      (unresolved || stale ? 'warning' : draft ? '' : 'ok')
                    }
                  >
                    <Icon
                      name={
                        unresolved || stale
                          ? 'clock'
                          : draft
                            ? 'preview'
                            : 'done'
                      }
                    />
                    {stale
                      ? 'Last saved view'
                      : task === 'Submitting'
                        ? 'Sending order'
                        : unresolved
                          ? 'Status unknown'
                          : draft
                            ? 'Order preview'
                            : focused?.state +
                              ' · Accepted at ' +
                              time(focused!.accepted_at)}
                  </div>
                  <h2 id="outcome" ref={heading} tabIndex={-1}>
                    {title}
                  </h2>
                  <p>
                    {task === 'Submitting'
                      ? 'Waiting for confirmation.'
                      : description}
                  </p>
                </div>
                <div
                  key={mode}
                  className="actions"
                  onClickCapture={(event) => {
                    if (event.detail > 1) {
                      event.preventDefault()
                      event.stopPropagation()
                    }
                  }}
                >
                  {draft ? (
                    <button
                      disabled={stale || busy || opening}
                      className="primary"
                      type="submit"
                    >
                      Submit order <Icon name="arrow" />
                    </button>
                  ) : (
                    <>
                      {!unresolved && (
                        <button
                          disabled={busy || stale}
                          className="primary"
                          type="button"
                          onClick={() => void startNew()}
                        >
                          New order <Icon name="arrow" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void inspect(reference)}
                      >
                        Check status
                      </button>
                    </>
                  )}
                  {mode === 'receipt' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setView('Orders')}
                      className="link"
                    >
                      View orders ↓
                    </button>
                  )}
                </div>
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
                      : (stale ? 'Stale · ' : 'As of ') + time(data.asOf)}
                  </span>
                  <button onClick={() => void refresh()} disabled={busy}>
                    <Icon name="refresh" />
                    Refresh
                  </button>
                </div>
              </div>
              <Records
                data={data}
                view={view}
                inspect={inspect}
                locked={busy || unresolved || stale}
              />
            </section>
          </>
        )}
      </main>
      {data && (
        <footer>
          <span>Simulated orders · Saved locally in PostgreSQL</span>
          {resetting ? (
            <div className="confirm">
              <strong>Start a new run for {account}?</strong>
              <button onClick={() => setResetting(false)}>Cancel</button>
              <button
                className="warning"
                disabled={busy}
                onClick={() => void startNew(true)}
              >
                Start new run
              </button>
            </div>
          ) : (
            <button
              disabled={busy || stale || unresolved}
              onClick={() => setResetting(true)}
            >
              Reset Account {account} <span aria-hidden="true">↺</span>
            </button>
          )}
        </footer>
      )}
    </>
  )
}
createRoot(document.getElementById('desk')!).render(<Desk />)
