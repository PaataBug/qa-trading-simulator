// View data only. These are example receipts, not server records.
// The UI previews one full fill per confirmed ticket, with no order routing.
export type Account = 'A' | 'B'
export type Side = 'Buy' | 'Sell'
export const views = ['Activity', 'Orders', 'Executions', 'Position'] as const
export type View = (typeof views)[number]
export type Ticket = { side: Side; quantity: number; reference: string }
export type Sample = Ticket & { id: string; fill: string; time: string }
type Entry = { time: string; action: string; reference: string; status: string }
type Preview =
  | { phase: 'draft' }
  | { phase: 'missing'; ticket: Ticket; time: string }
  | {
      phase: 'waiting'
      ticket: Ticket
      operation: 'submit' | 'check' | 'retry' | 'example'
    }
  | { phase: 'receipt'; sample: Sample; checked: boolean }

export type Session = {
  side: Side
  input: string
  preview: Preview
  log: Entry[]
  samples: Sample[]
  view: View
  updated: string
}
export const signed = (n: number) =>
  n > 0 ? '+' + n : String(n).replace('-', '−')
export const units = (n: number) => n + ' ' + (n === 1 ? 'unit' : 'units')
export const net = (items: Sample[]) =>
  items.reduce(
    (total, r) => total + (r.side === 'Buy' ? r.quantity : -r.quantity),
    0,
  )
export const clock = () => new Date().toTimeString().slice(0, 8)
export function blank(time: string): Session {
  return {
    side: 'Buy',
    input: '100',
    preview: { phase: 'draft' },
    log: [{ time, action: 'Session opened', reference: '—', status: 'Ready' }],
    samples: [],
    view: 'Activity',
    updated: time,
  }
}
export function quantityError(value: string) {
  if (!value.trim()) return 'Enter a quantity.'
  if (!/^[0-9]+$/.test(value) || Number(value) < 1 || Number(value) > 9999)
    return 'Enter a whole number from 1 to 9,999.'
  return ''
}
export const referenceFor = (account: Account, s: Session) =>
  account + (17 + s.samples.length)
export function showSubmission(
  s: Session,
  ticket: Ticket,
  time: string,
  timeout: boolean,
): Session {
  if (s.preview.phase !== 'draft') return s
  const log = [
    {
      time,
      action: ticket.side + ' ' + ticket.quantity + ' SIM-A',
      reference: ticket.reference,
      status: 'Submitted',
    },
    ...s.log,
  ]
  return {
    ...s,
    view: 'Activity',
    updated: time,
    log,
    preview: {
      phase: 'waiting',
      ticket,
      operation: timeout ? 'example' : 'submit',
    },
  }
}
export function recover(
  s: Session,
  operation: 'retry' | 'check',
  time: string,
): Session {
  if (s.preview.phase !== 'missing') return s
  const ticket = s.preview.ticket
  const log =
    operation === 'retry'
      ? [
          {
            time,
            action: 'Retry order',
            reference: ticket.reference,
            status: 'Submitted',
          },
          ...s.log,
        ]
      : s.log
  return {
    ...s,
    view: 'Activity',
    log,
    preview: { phase: 'waiting', ticket, operation },
    updated: time,
  }
}
export function finishPreview(
  s: Session,
  account: Account,
  time: string,
): Session {
  if (s.preview.phase !== 'waiting') return s
  const { ticket, operation } = s.preview
  if (operation === 'example') {
    return {
      ...s,
      updated: time,
      log: [
        {
          time,
          action: 'Confirmation',
          reference: ticket.reference,
          status: 'Timed out',
        },
        ...s.log,
      ],
      preview: { phase: 'missing', ticket, time },
    }
  }
  const checked = operation === 'check'
  const sample: Sample = {
    ...ticket,
    time,
    id: 'O-' + ((account === 'A' ? 301 : 701) + s.samples.length),
    fill: 'F-' + account + (s.samples.length + 1),
  }
  const row = {
    time,
    action: checked ? 'Status checked' : 'Confirmation',
    reference: ticket.reference,
    status: sample.id + ' · Filled',
  }
  return {
    ...s,
    updated: time,
    samples: [sample, ...s.samples],
    log: [row, ...s.log],
    preview: { phase: 'receipt', sample, checked },
  }
}
