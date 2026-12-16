import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  blank,
  clock,
  net,
  quantityError,
  recover,
  referenceFor,
  finishPreview,
  showSubmission,
  signed,
  units,
  views,
} from './preview'
import type { Account, Session, View } from './preview'
import './desk.css'

const paths = {
  brand: 'M2 8h19l-5-5M22 16H3l5 5M6 12h12',
  sheet: 'M4 3h16v18H4zM8 8h8M8 12h8M8 16h4',
  preview:
    'M3 12s3-7 9-7 9 7 9 7-3 7-9 7-9-7-9-7z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l5 3',
  done: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7',
  refresh: 'M21 4v7h-7M21 11a9 9 0 1 0-1.5 6',
  arrow: 'M3 12h17m-7-7 7 7-7 7',
}
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.65"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}

function Records({ session: s }: { session: Session }) {
  let columns: string[], rows: ReactNode[][]
  switch (s.view) {
    case 'Activity':
      columns = ['Time', 'Action', 'Reference', 'Status']
      rows = s.log.map((r) => [
        <time>{r.time}</time>,
        r.action,
        <code>{r.reference}</code>,
        <span
          className={
            r.status === 'Timed out'
              ? 'warning'
              : r.status.includes('Filled')
                ? 'ok'
                : ''
          }
        >
          {r.status}
        </span>,
      ])
      break
    case 'Orders':
      columns = ['Order ID', 'Reference', 'Order', 'Filled units', 'Status']
      rows = s.samples.map((r) => [
        <code>{r.id}</code>,
        <code>{r.reference}</code>,
        r.side + ' SIM-A',
        r.quantity,
        <span className="ok">Filled</span>,
      ])
      break
    case 'Executions':
      columns = ['Time', 'Execution', 'Order ID', 'Side', 'Units']
      rows = s.samples.map((r) => [
        <time>{r.time}</time>,
        <code>{r.fill}</code>,
        <code>{r.id}</code>,
        r.side,
        r.quantity,
      ])
      break
    case 'Position':
      columns = ['Instrument', 'Open units', 'Filled units', 'Net position']
      rows = [
        [
          'SIM-A',
          '0',
          s.samples.reduce((n, r) => n + r.quantity, 0),
          <strong>{signed(net(s.samples))}</strong>,
        ],
      ]
  }
  const unresolved =
    s.preview.phase === 'missing' || s.preview.phase === 'waiting'
  return (
    <>
      {unresolved && s.view !== 'Activity' && (
        <p className="notice">
          Last confirmed records only. The latest order is still unconfirmed.
        </p>
      )}
      {rows.length ? (
        <table aria-label={s.view}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th scope="col" key={c}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td data-label={columns[j]} key={columns[j]}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">
          No confirmed {s.view.toLowerCase()} for this account yet.
        </p>
      )}
    </>
  )
}

function Desk() {
  const [book, setBook] = useState(() => {
    const now = clock()
    return { A: blank(now), B: blank(now) }
  })
  const [account, setAccount] = useState<Account>('A')
  const [resetting, setResetting] = useState(false)
  const [touched, setTouched] = useState(false)
  const [refreshed, setRefreshed] = useState(false)
  const [openingDraft, setOpeningDraft] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const reset = useRef<HTMLButtonElement>(null)
  const outcome = useRef<HTMLHeadingElement>(null)
  const history = useRef<HTMLDivElement>(null)
  const s = book[account],
    p = s.preview
  const draft = p.phase === 'draft',
    busy = p.phase === 'waiting',
    missing = p.phase === 'missing'
  const err = quantityError(s.input)
  const quantity = Number(s.input)
  const ticket = draft
    ? { reference: referenceFor(account, s), side: s.side, quantity }
    : p.phase === 'receipt'
      ? p.sample
      : p.ticket
  const position = net(s.samples)
  const next = position + (s.side === 'Buy' ? quantity : -quantity)

  function update(fn: (old: Session) => Session) {
    setBook((prev) => ({ ...prev, [account]: fn(prev[account]) }))
  }
  function changeView(view: View) {
    update((old) => ({ ...old, view }))
    setRefreshed(false)
  }
  function send(timeout: boolean) {
    if (!draft || openingDraft) return
    if (err) {
      setTouched(true)
      input.current?.focus()
      return
    }
    const time = clock()
    update((old) => showSubmission(old, ticket, time, timeout))
    setRefreshed(false)
    setResetting(false)
  }
  function resume(operation: 'check' | 'retry') {
    const time = clock()
    update((old) => recover(old, operation, time))
    setRefreshed(false)
    setResetting(false)
  }
  useEffect(() => {
    if (
      (p.phase === 'receipt' || p.phase === 'missing') &&
      document.activeElement === document.body
    ) {
      outcome.current?.focus({ preventScroll: true })
    }
  }, [p])
  // Short visual transition only. No request or real execution is scheduled.
  useEffect(() => {
    if (p.phase !== 'waiting') return
    const timer = window.setTimeout(
      () => {
        const time = clock()
        setBook((prev) =>
          prev[account].preview === p
            ? {
                ...prev,
                [account]: finishPreview(prev[account], account, time),
              }
            : prev,
        )
      },
      p.operation === 'example' ? 1200 : 600,
    )
    return () => window.clearTimeout(timer)
  }, [p, account])
  useEffect(() => {
    if (!refreshed) return
    const timer = window.setTimeout(() => setRefreshed(false), 1400)
    return () => window.clearTimeout(timer)
  }, [refreshed])
  // The next ticket's submit button occupies the same space as New order.
  // Absorb the second click of a double-click while leaving the fields editable.
  useEffect(() => {
    if (!openingDraft) return
    const timer = window.setTimeout(() => setOpeningDraft(false), 650)
    return () => window.clearTimeout(timer)
  }, [openingDraft])
  function newDraft(clear: boolean) {
    setOpeningDraft(!clear)
    const time = clock()
    update((old) =>
      clear
        ? blank(time)
        : { ...old, preview: { phase: 'draft' }, view: 'Activity' },
    )
    setResetting(false)
    setTouched(false)
    setRefreshed(false)
    requestAnimationFrame(() => input.current?.focus())
  }
  const stamp = draft
    ? 'Order preview'
    : busy
      ? 'Simulated order'
      : missing
        ? 'Timed out · ' + p.time
        : 'Filled · ' + p.sample.time
  const title = draft
    ? err
      ? 'Check quantity'
      : 'Ready to submit'
    : busy
      ? p.operation === 'check'
        ? 'Checking status…'
        : p.operation === 'retry'
          ? 'Retrying…'
          : 'Submitting…'
      : missing
        ? 'Confirmation missing'
        : p.checked
          ? 'Order found'
          : 'Order confirmed'
  const detail = draft
    ? err
      ? 'Use a whole number from 1 to 9,999 units.'
      : (s.side === 'Buy' ? 'Buying ' : 'Selling ') +
        units(quantity) +
        ' of SIM-A at market would move your position from ' +
        signed(position) +
        ' to ' +
        signed(next) +
        (Math.abs(next) === 1 ? ' unit.' : ' units.')
    : busy
      ? 'Waiting for the sample confirmation.'
      : missing
        ? 'Your order may have gone through. Check its status before you retry.'
        : 'Order ' +
          p.sample.id +
          ' was filled for ' +
          units(p.sample.quantity) +
          '. ' +
          (p.checked
            ? 'Checking status did not submit another order.'
            : 'Your simulated position is now ' + signed(position) + ' units.')
  return (
    <>
      <header>
        <div className="brand">
          <Icon name="brand" />
          Order lab <span>Simulation</span>
        </div>
        <span className="deskLabel">Trading desk</span>
        <select
          aria-label="Simulated account"
          value={account}
          disabled={busy}
          onChange={(e) => {
            setAccount(e.target.value as Account)
            setResetting(false)
            setTouched(false)
            setRefreshed(false)
          }}
        >
          <option value="A">Account A</option>
          <option value="B">Account B</option>
        </select>
      </header>
      <main>
        <form
          className="spread"
          noValidate
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.repeat) e.preventDefault()
          }}
          onSubmit={(e) => {
            e.preventDefault()
            send(false)
          }}
        >
          <section aria-labelledby="ticket-title">
            <div className="ticketHead">
              <div className="eyebrow">
                <Icon name="sheet" />
                Order details
              </div>
              {draft && (
                <div className="sides" role="group" aria-label="Order side">
                  {(['Buy', 'Sell'] as const).map((side) => (
                    <button
                      type="button"
                      key={side}
                      aria-pressed={s.side === side}
                      onClick={() => update((old) => ({ ...old, side }))}
                    >
                      {side}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <h1 id="ticket-title">
              <em>{ticket.side}</em> SIM-A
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
                    <div className="amount">
                      <input
                        id="amount"
                        ref={input}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        required
                        value={s.input}
                        aria-invalid={touched && !!err}
                        aria-describedby={
                          touched && err ? 'qty-error' : 'qty-description'
                        }
                        onChange={(e) => {
                          const value = e.target.value
                          setTouched(true)
                          update((old) => ({ ...old, input: value }))
                        }}
                        onBlur={() => setTouched(true)}
                      />
                      <span>units</span>
                    </div>
                  ) : (
                    units(ticket.quantity)
                  )}
                  {draft && touched && err && (
                    <div id="qty-error" className="warning" role="alert">
                      {err}
                    </div>
                  )}
                </dd>
              </div>
              <div>
                <dt>Client reference</dt>
                <dd>
                  <code>{ticket.reference}</code>
                </dd>
              </div>
            </dl>
            <span className="sr" id="qty-description">
              Use whole units from 1 to 9,999.
            </span>
          </section>
          <section className="status" aria-labelledby="outcome">
            <div aria-live="polite" aria-atomic="true">
              <div
                className={
                  'eyebrow ' +
                  (missing ? 'warning' : p.phase === 'receipt' ? 'ok' : '')
                }
              >
                <Icon
                  name={
                    draft ? 'preview' : p.phase === 'receipt' ? 'done' : 'clock'
                  }
                />
                {stamp}
              </div>
              <h2 id="outcome" tabIndex={-1} ref={outcome}>
                {title}
              </h2>
              <p>{detail}</p>
            </div>
            {/* Keep New order from becoming a submit button during the same click. */}
            <div className="actions" key={p.phase}>
              {draft ? (
                <>
                  <button
                    type="submit"
                    className="primary"
                    disabled={openingDraft}
                  >
                    Submit order <Icon name="arrow" />
                  </button>
                  <button
                    type="button"
                    disabled={openingDraft}
                    onClick={() => send(true)}
                  >
                    Preview timeout
                  </button>
                </>
              ) : busy ? (
                <button type="button" className="primary" disabled>
                  {title}
                </button>
              ) : missing ? (
                <>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => resume('check')}
                  >
                    Check status
                  </button>
                  <button type="button" onClick={() => resume('retry')}>
                    Retry order
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => newDraft(false)}
                  >
                    New order <Icon name="arrow" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      changeView('Orders')
                      history.current
                        ?.querySelector<HTMLButtonElement>(
                          '[data-view="Orders"]',
                        )
                        ?.focus()
                    }}
                  >
                    View order history
                  </button>
                </>
              )}
            </div>
          </section>
        </form>
        <section className="records" aria-label="Simulated account records">
          <div className="toolbar">
            <div
              className="views"
              ref={history}
              role="group"
              aria-label="Account records"
            >
              {views.map((view) => (
                <button
                  key={view}
                  type="button"
                  data-view={view}
                  aria-pressed={view === s.view}
                  onClick={() => changeView(view)}
                >
                  {view}
                </button>
              ))}
            </div>
            <div className="refresh">
              <span role="status">
                {refreshed
                  ? 'Updated '
                  : s.view === 'Activity'
                    ? 'Browser activity'
                    : 'As of '}
                {(refreshed || s.view !== 'Activity') && s.updated}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const updated = clock()
                  update((old) => ({ ...old, updated }))
                  setRefreshed(true)
                }}
              >
                <Icon name="refresh" />
                Refresh
              </button>
            </div>
          </div>
          <Records session={s} />
        </section>
      </main>
      <footer>
        <span>Simulated orders only · Cleared on reload</span>
        {resetting ? (
          <div className="confirm">
            <strong>Clear Account {account}?</strong>
            <button
              onClick={() => {
                setResetting(false)
                requestAnimationFrame(() => reset.current?.focus())
              }}
            >
              Cancel
            </button>
            <button className="warning" onClick={() => newDraft(true)}>
              Clear account
            </button>
          </div>
        ) : (
          <button
            ref={reset}
            onClick={() => setResetting(true)}
            disabled={busy}
          >
            Reset Account {account} <span aria-hidden="true">↺</span>
          </button>
        )}
      </footer>
    </>
  )
}
createRoot(document.getElementById('desk')!).render(<Desk />)
