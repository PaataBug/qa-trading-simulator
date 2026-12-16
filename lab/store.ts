import { Pool, type PoolClient } from 'pg'
import type { Account, Ticket } from '../src/desk/preview'

export const pool = new Pool({
  host: '/var/run/postgresql',
  user: 'order_desk',
  database: 'order_lab',
  max: 12,
  connectionTimeoutMillis: 3000,
  statement_timeout: 5000,
})
pool.on('error', () => console.error('Database connection closed'))
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export type Scope = { account: Account; run: string }
export type Body = Record<string, unknown>
type Client = PoolClient

// Every write locks its run first. This serializes reset, position updates
// and fills within one exercise, while independent accounts can progress.
export async function scoped<T>(
  scope: Scope,
  write: boolean,
  fn: (db: Client) => Promise<T>,
  source = pool,
  access: 'active' | 'inspection' = 'active',
): Promise<T> {
  const db = await source.connect()
  try {
    await db.query(
      write ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
    )
    const row = (
      await db.query(
        'SELECT archived_at FROM runs WHERE id=$1 AND account=$2' +
          (write ? ' FOR UPDATE' : ''),
        [scope.run, scope.account],
      )
    ).rows[0]
    if (!row) throw new Problem(404, 'Unknown run')
    if (row.archived_at && (write || access !== 'inspection'))
      throw new Problem(409, 'Run archived')
    const result = await fn(db)
    await db.query('COMMIT')
    return result
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}

export async function active(account: Account): Promise<Scope> {
  const { rows } = await pool.query(
    'SELECT id FROM runs WHERE account=$1 AND archived_at IS NULL',
    [account],
  )
  if (!rows.length) throw new Problem(503, 'No active run')
  return { account, run: rows[0].id }
}
export async function nextDraft(s: Scope, source = pool) {
  return scoped(
    s,
    true,
    async (db) => {
      const n = (
        await db.query(
          'UPDATE runs SET next_ref=next_ref+1 WHERE id=$1 RETURNING next_ref-1 AS n',
          [s.run],
        )
      ).rows[0].n
      const reference = s.account + String(n)
      await db.query('INSERT INTO drafts(run_id,reference) VALUES($1,$2)', [
        s.run,
        reference,
      ])
      return { reference }
    },
    source,
  )
}
export async function reset(s: Scope) {
  return scoped(s, true, async (db) => {
    await db.query(
      'UPDATE runs SET archived_at=clock_timestamp() WHERE id=$1',
      [s.run],
    )
    const run = (
      await db.query('INSERT INTO runs(account) VALUES ($1) RETURNING id', [
        s.account,
      ])
    ).rows[0].id
    await db.query('INSERT INTO positions(run_id) VALUES($1)', [run])
    return { account: s.account, run }
  })
}
async function record(
  db: Client,
  run: string,
  reference: string,
  action: string,
  detail: string,
) {
  await db.query(
    `WITH step AS (UPDATE runs SET revision=revision+1 WHERE id=$1 RETURNING id,revision)
 INSERT INTO events(run_id,seq,reference,action,detail) SELECT id,revision,$2,$3,$4 FROM step`,
    [run, reference, action, detail],
  )
}
async function find(db: Client, run: string, ref: string) {
  return (
    await db.query(
      'SELECT * FROM orders WHERE run_id=$1 AND reference=$2 ORDER BY id',
      [run, ref],
    )
  ).rows
}
export const lookup = (s: Scope, ref: string, source = pool) =>
  scoped(
    s,
    false,
    async (db) => ({ orders: await find(db, s.run, ref) }),
    source,
  )

// Only called within the same run-locked transaction as the ledger update.
// The staged fixture drives this function directly. No fill controls in HTTP.
export async function applyFill(
  db: Client,
  s: Scope,
  id: string,
  orderId: number,
  quantity: number,
) {
  const exec = (
    await db.query('SELECT * FROM executions WHERE run_id=$1 AND id=$2', [
      s.run,
      id,
    ])
  ).rows[0]
  if (exec) {
    if (exec.order_id !== orderId || exec.quantity !== quantity)
      throw new Problem(409, 'Execution terms changed')
    return false
  }
  const order = (
    await db.query(
      'SELECT * FROM orders WHERE run_id=$1 AND id=$2 FOR UPDATE',
      [s.run, orderId],
    )
  ).rows[0]
  if (!order) throw new Problem(404, 'Unknown order')
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > order.outstanding
  )
    throw new Problem(422, 'Invalid fill quantity')
  await db.query(
    'INSERT INTO executions(run_id,id,order_id,quantity) VALUES ($1,$2,$3,$4)',
    [s.run, id, orderId, quantity],
  )
  await db.query(
    'UPDATE orders SET filled=filled+$1 WHERE id=$2 AND run_id=$3',
    [quantity, orderId, s.run],
  )
  const pos = await db.query(
    'UPDATE positions SET net=net+$2 WHERE run_id=$1',
    [s.run, order.side === 'Buy' ? quantity : -quantity],
  )
  if (pos.rowCount !== 1) throw new Error('Position missing')
  await record(
    db,
    s.run,
    order.reference,
    'Execution ' + id,
    'O-' + orderId + ' · ' + quantity + ' units',
  )
  return true
}

export async function cancel(s: Scope, id: unknown, source: Pool) {
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1)
    throw new Problem(422, 'Invalid order')
  return scoped(
    s,
    true,
    async (db) => {
      const order = (
        await db.query(
          'SELECT * FROM orders WHERE run_id=$1 AND id=$2 FOR UPDATE',
          [s.run, id],
        )
      ).rows[0]
      if (!order) throw new Problem(404, 'Unknown order')
      if (order.cancelled) return order
      if (!order.outstanding) throw new Problem(409, 'Nothing open')
      const updated = (
        await db.query(
          'UPDATE orders SET cancelled=outstanding WHERE run_id=$1 AND id=$2 RETURNING *',
          [s.run, id],
        )
      ).rows[0]
      await record(
        db,
        s.run,
        order.reference,
        'Cancelled',
        'O-' + id + ' · ' + updated.cancelled + ' units',
      )
      return updated
    },
    source,
  )
}
const valid = (b: Body) =>
  typeof b.reference === 'string' &&
  /^[AB][0-9]{1,10}$/.test(b.reference) &&
  b.instrument === 'SIM-A' &&
  b.kind === 'Market' &&
  (b.side === 'Buy' || b.side === 'Sell') &&
  typeof b.quantity === 'number' &&
  Number.isInteger(b.quantity) &&
  b.quantity >= 1 &&
  b.quantity <= 9999 &&
  Object.keys(b).length === 5

async function insertOnce(db: Client, s: Scope, ticket: Ticket) {
  return db.query(
    `INSERT INTO orders(run_id,account,reference,instrument,kind,side,quantity)
 VALUES ($1,$2,$3,'SIM-A','Market',$4,$5) ON CONFLICT(run_id,account,reference) DO NOTHING RETURNING id`,
    [s.run, s.account, ticket.reference, ticket.side, ticket.quantity],
  )
}

export async function accept(
  db: Client,
  s: Scope,
  b: Body,
  mode: 'full' | 'pending' = 'full',
  insert = insertOnce,
) {
  const ref =
    typeof b.reference === 'string' && /^[AB][0-9]{1,10}$/.test(b.reference)
      ? b.reference
      : '—'
  const terms = {
    side: b.side,
    quantity: b.quantity,
    instrument: b.instrument,
    kind: b.kind,
  }
  async function attempt(outcome: string, orderId: number | null) {
    const { rows } = await db.query(
      `INSERT INTO requests(run_id,reference,terms,outcome,order_id)
   VALUES($1,$2,$3,$4,$5) RETURNING id`,
      [s.run, ref, valid(b) ? terms : { invalid: true }, outcome, orderId],
    )
    const requestId = 'R-' + rows[0].id
    const summary = valid(b)
      ? b.side + ' ' + b.quantity + ' SIM-A'
      : 'Invalid order'
    await record(
      db,
      s.run,
      ref,
      requestId + ' · ' + summary,
      outcome + (orderId ? ' · O-' + orderId : ''),
    )
    return requestId
  }
  if (
    !valid(b) ||
    !(
      await db.query('SELECT 1 FROM drafts WHERE run_id=$1 AND reference=$2', [
        s.run,
        ref,
      ])
    ).rowCount
  ) {
    return {
      status: 422,
      data: {
        requestId: await attempt('Rejected', null),
        error: 'Invalid order or unreserved reference',
      },
    }
  }
  const ticket = b as Ticket
  const inserted = await insert(db, s, ticket)
  const replayed = !inserted.rowCount
  if (replayed) {
    const existing = (await find(db, s.run, ref))[0]
    if (Object.entries(terms).some(([key, value]) => existing[key] !== value)) {
      return {
        status: 409,
        data: {
          requestId: await attempt('Conflict', existing.id),
          error: 'Reference already used with different terms',
        },
      }
    }
    return {
      status: 200,
      data: {
        requestId: await attempt('Replayed', existing.id),
        replayed,
        order: existing,
      },
    }
  }
  const id = inserted.rows[0].id
  const requestId = await attempt('Created', id)
  if (mode === 'full') await applyFill(db, s, 'F-' + id, id, ticket.quantity)
  return {
    status: 201,
    data: {
      requestId,
      replayed,
      order: (await find(db, s.run, ref)).find((o) => o.id === id),
    },
  }
}
export const submit = (s: Scope, b: Body) =>
  scoped(s, true, (db) => accept(db, s, b))
export const snapshot = (s: Scope, source = pool) =>
  scoped(s, false, (db) => snapshotInTransaction(db, s), source)
export async function snapshotInTransaction(db: Client, s: Scope) {
  const rows = async (sql: string) => (await db.query(sql, [s.run])).rows
  const run = (
    await rows('SELECT revision,started_at FROM runs WHERE id=$1')
  )[0]
  const orders = await rows(
    'SELECT * FROM orders WHERE run_id=$1 ORDER BY id DESC',
  )
  const executions =
    await rows(`SELECT x.id,x.order_id,x.quantity,x.executed_at,o.side FROM executions x
 JOIN orders o ON o.id=x.order_id AND o.run_id=x.run_id WHERE x.run_id=$1 ORDER BY x.executed_at DESC,x.id DESC`)
  const events = await rows(
    'SELECT * FROM events WHERE run_id=$1 ORDER BY seq DESC',
  )
  const position = (
    await rows(`SELECT net::text, (SELECT COALESCE(sum(outstanding),0) FROM orders WHERE run_id=$1)::text AS open,
 (SELECT COALESCE(sum(quantity),0) FROM executions WHERE run_id=$1)::text AS gross FROM positions WHERE run_id=$1`)
  )[0]
  if (!position) throw new Error('Missing position')
  return {
    ...s,
    ...run,
    position,
    orders,
    executions,
    events,
    asOf: new Date().toISOString(),
  }
}
