import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Mode, Ticket, Row } from '../api/orders.client'
type Request = {
  id: number
  attempt: string
  reference: string
  terms: Omit<Ticket, 'reference'>
  order_id: number
  outcome: string
}
export type Ledger = {
  run: string
  account: string
  scenario: Mode
  held: number | null
  holdStarted: string | null
  requests: Request[]
  orders: Row[]
  fills: { id: string; order_id: number; quantity: number }[]
  net: number
}
const execute = promisify(execFile)
// A new psql connection per read. Never join fills onto the order count.
export async function readLedger(
  mode: Mode,
  run: string,
  account: 'A' | 'B' = 'A',
): Promise<Ledger> {
  const project = process.env.RETRY_PROJECT ?? ''
  if (
    !/^paata-retry-[a-f0-9-]{12}$/.test(project) ||
    !/^[a-f0-9-]{36}$/.test(run) ||
    !['A', 'B'].includes(account) ||
    !['hidden', 'corrected', 'defect'].includes(mode)
  )
    throw Error('Disposable fixture required')
  const query = `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
 SELECT json_build_object('run',r.id,'account',r.account,'scenario',e.scenario,
 'held',e.held_request,'holdStarted',e.hold_started,'net',p.net,
 'requests',coalesce((SELECT json_agg(json_build_object('id',q.id,'reference',q.reference,
 'terms',q.terms,'order_id',q.order_id,'attempt',b.attempt,'outcome',q.outcome) ORDER BY q.id)
 FROM requests q LEFT JOIN browser_attempts b ON b.request_id=q.id WHERE q.run_id=r.id),'[]'),
 'orders',coalesce((SELECT json_agg(o ORDER BY o.id) FROM orders o WHERE o.run_id=r.id AND o.account=r.account),'[]'),
 'fills',coalesce((SELECT json_agg(x ORDER BY x.id) FROM executions x WHERE x.run_id=r.id),'[]'))
 FROM runs r JOIN exercises e ON e.run_id=r.id JOIN positions p ON p.run_id=r.id
 WHERE r.id='${run}' AND r.account='${account}' AND r.archived_at IS NULL; COMMIT;`
  const { stdout } = await execute(
    'docker',
    [
      '--context',
      process.env.LAB_CONTEXT || 'desktop-linux',
      'compose',
      '-f',
      'compose.exercise.yaml',
      '-p',
      project,
      'exec',
      '-T',
      mode,
      'psql',
      '-X',
      '-qtA',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'order_desk',
      '-d',
      'order_lab',
      '-c',
      query,
    ],
    { timeout: 8000, windowsHide: true },
  )
  const d: Ledger = JSON.parse(stdout)
  if (d.run !== run || d.scenario !== mode || d.account !== account)
    throw Error('Wrong SQL scope')
  return d
}
