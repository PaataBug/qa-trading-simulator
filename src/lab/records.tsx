import type { ReactNode } from 'react'
import { signed, type View, type Account, type Side } from '../desk/preview'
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
export function Icon({ name }: { name: keyof typeof paths }) {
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

export type Order = {
  accepted_at: string
  reference: string
  id: number
  side: Side
  quantity: number
  cancelled?: number
  state: string
  filled: number
  outstanding: number
}
export type Snapshot = {
  account: Account
  run: string
  asOf: string
  started_at: string
  revision: number
  position: { net: string; gross: string; open: string }
  orders: Order[]
  executions: {
    id: string
    order_id: number
    quantity: number
    side: Side
    executed_at: string
  }[]
  events: {
    action: string
    reference: string
    detail: string
    happened_at: string
  }[]
}
const fmt = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium' })
export const time = (t: string) => fmt.format(new Date(t))
const timeCell = (t: string) => <time dateTime={t}>{time(t)}</time>
export function Records({
  data,
  view,
  inspect,
  locked,
}: {
  data: Snapshot
  view: View
  inspect: (ref: string, id: number) => void
  locked: boolean
}) {
  let headers: string[], rows: ReactNode[][]
  if (view === 'Activity') {
    headers = ['Time', 'Action', 'Reference', 'Result']
    rows = data.events.map((e) => [
      timeCell(e.happened_at),
      e.action,
      <code>{e.reference}</code>,
      <span className={/Rejected|Conflict/.test(e.detail) ? 'warning' : ''}>
        {e.detail}
      </span>,
    ])
    rows.push([timeCell(data.started_at), 'Run started', '—', 'Flat position'])
  } else if (view === 'Orders') {
    headers = [
      'Order ID',
      'Reference',
      'Order',
      'Quantity',
      'Filled',
      'Open',
      'Status',
    ]
    rows = data.orders.map((o) => [
      <button
        disabled={locked}
        className="lookup"
        onClick={() => inspect(o.reference, o.id)}
        aria-label={'Check order O-' + o.id}
      >
        O-{o.id}
      </button>,
      <code>{o.reference}</code>,
      o.side + ' SIM-A',
      o.quantity,
      o.filled,
      o.outstanding,
      <span className={o.state === 'Filled' ? 'ok' : ''}>{o.state}</span>,
    ])
  } else if (view === 'Executions') {
    headers = ['Time', 'Execution', 'Order ID', 'Side', 'Units']
    rows = data.executions.map((x) => [
      timeCell(x.executed_at),
      <code>{x.id}</code>,
      <code>O-{x.order_id}</code>,
      x.side,
      x.quantity,
    ])
  } else {
    headers = ['Instrument', 'Open units', 'Filled units', 'Net position']
    rows = [
      [
        'SIM-A',
        data.position.open,
        data.position.gross,
        <strong>{signed(Number(data.position.net))}</strong>,
      ],
    ]
  }
  return rows.length ? (
    <table aria-label={view}>
      <thead>
        <tr>
          {headers.map((h) => (
            <th scope="col" key={h}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td data-label={headers[j]} key={headers[j]}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <p className="empty">No {view.toLowerCase()} in this run.</p>
  )
}
