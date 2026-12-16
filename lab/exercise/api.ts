import { createServer, type IncomingMessage } from 'node:http'
import { readFileSync } from 'node:fs'
import { Pool } from 'pg'
import {
  Problem,
  scoped,
  nextDraft,
  accept,
  cancel,
  snapshot,
  snapshotInTransaction,
  lookup,
  type Body,
  type Scope,
} from '../store'

const desk = readFileSync('index.html')
function connect(name: string) {
  const db = new Pool({
    host: '/db/' + name,
    user: 'order_desk',
    database: 'order_lab',
    max: 8,
    connectionTimeoutMillis: 2500,
    statement_timeout: 5000,
  })
  db.on('error', () => console.error('Exercise database disconnected'))
  return db
}
const sources = {
  defect: connect('defect'),
  corrected: connect('corrected'),
  hidden: connect('hidden'),
}
// A reader never borrows the connection that accepted the order.
const readers = {
  defect: connect('defect'),
  corrected: connect('corrected'),
  hidden: connect('hidden'),
}
type Scenario = keyof typeof sources
function scenario(value: unknown): Scenario {
  if (value === 'defect' || value === 'corrected' || value === 'hidden')
    return value
  throw new Problem(422, 'Choose an exercise')
}
async function body(req: IncomingMessage): Promise<Body> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new Problem(400, 'Expected JSON')
  let text = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    text += part
    if (text.length > 4096) throw new Problem(413, 'Body too large')
  }
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error()
    return parsed
  } catch {
    throw new Problem(400, 'Malformed JSON')
  }
}
const ok = (data: unknown, status = 200) => ({ status, data })

async function start(mode: Scenario, account: unknown, shared: unknown) {
  if (account !== 'A' && account !== 'B')
    throw new Problem(422, 'Unknown account')
  const reference =
    shared === true && mode === 'corrected' ? 'A17' : account + '17'
  const {
    rows: [row],
  } = await sources[mode].query(
    `
    WITH r AS (INSERT INTO runs(account,next_ref) VALUES ($1,18) RETURNING id),
    p AS (INSERT INTO positions(run_id) SELECT id FROM r),
    d AS (INSERT INTO drafts(run_id,reference) SELECT id,$2 FROM r)
    INSERT INTO exercises(run_id,target,scenario) SELECT id,$2,$3 FROM r
    RETURNING run_id AS run,session_id AS token`,
    [account, reference, mode],
  )
  return ok({ ...row, account, reference, scenario: mode }, 201)
}
async function submit(s: Scope, b: Body, mode: Scenario, attempt: unknown) {
  const source = sources[mode]
  const target = s.account === 'A' && b.reference === 'A17'
  const faulty = mode !== 'corrected'
  const result = await scoped(
    s,
    true,
    async (db) => {
      // Only exercise databases without a unique constraint need the alternate insert.
      // Allow exactly one duplicate of the target. All other terms still go through
      // the same conflict, request history and execution paths as the regular desk.
      const prior =
        faulty && typeof b.reference === 'string'
          ? (
              await db.query(
                'SELECT side,quantity FROM orders WHERE run_id=$1 AND reference=$2 ORDER BY id',
                [s.run, b.reference],
              )
            ).rows
          : []
      const second =
        target &&
        prior.length === 1 &&
        prior[0].quantity === b.quantity &&
        prior[0].side === b.side
      const outcome = await accept(
        db,
        s,
        b,
        mode === 'hidden' && second ? 'pending' : 'full',
        faulty
          ? () =>
              db.query(
                `INSERT INTO orders(run_id,account,reference,instrument,kind,side,quantity)
      SELECT $1,$2,$3,'SIM-A','Market',$4,$5 WHERE $6::boolean RETURNING id`,
                [
                  s.run,
                  s.account,
                  b.reference,
                  b.side,
                  b.quantity,
                  !prior.length || second,
                ],
              )
          : undefined,
      )
      if (
        typeof attempt === 'string' &&
        /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(attempt)
      ) {
        await db.query(
          'INSERT INTO browser_attempts(request_id,attempt) VALUES($1,$2)',
          [Number(outcome.data.requestId.slice(2)), attempt],
        )
      }
      const claimed =
        target &&
        outcome.status === 201 &&
        (
          await db.query(
            'UPDATE exercises SET held_request=$2 WHERE run_id=$1 AND target=$3 AND held_request IS NULL',
            [s.run, Number(outcome.data.requestId.slice(2)), b.reference],
          )
        ).rowCount === 1
      return { ...outcome, claimed }
    },
    source,
  )
  if (result.claimed) {
    // scoped() has committed and released the ledger connection. This second
    // transaction makes the interruption observable to a separate SQL reader.
    await source.query(
      'UPDATE exercises SET hold_started=clock_timestamp() WHERE run_id=$1 AND hold_started IS NULL',
      [s.run],
    )
  }
  return result
}
async function api(req: IncomingMessage, url: URL) {
  const post = req.method === 'POST'
  const data = post ? await body(req) : {}
  if (post && url.pathname === '/api/exercises')
    return start(scenario(data.scenario), data.account, data.shared)
  const path =
    /^\/api\/(defect|corrected|hidden)\/runs\/([a-f0-9-]{36})\/(orders|inspection|snapshot|drafts|finish|cancel)$/.exec(
      url.pathname,
    )
  if (!path) throw new Problem(404, 'Unknown route')
  const [, name, run, action] = path
  const mode = scenario(name)
  const db = sources[mode]
  const {
    rows: [record],
  } = await db.query(
    'SELECT r.account FROM exercises e JOIN runs r ON r.id=e.run_id WHERE run_id::text=$1 AND session_id::text=$2 AND scenario=$3',
    [run, String(req.headers['x-demo-session'] || ''), mode],
  )
  if (!record) throw new Problem(401, 'Unknown exercise session')
  const s: Scope = { run, account: record.account }
  if (post && action === 'orders')
    return submit(s, data, mode, req.headers['x-attempt-id'])
  if (post && action === 'cancel' && mode === 'corrected')
    return ok({ order: await cancel(s, data.id, db) })
  if (post && action === 'drafts') return ok(await nextDraft(s, db), 201)
  if (post && action === 'finish')
    return scoped(
      s,
      true,
      async (client) => {
        await client.query(
          'UPDATE runs SET archived_at=clock_timestamp() WHERE id=$1',
          [run],
        )
        return ok({ archived: true })
      },
      db,
    )
  if (!post && action === 'inspection')
    return scoped(
      s,
      false,
      async (client) => {
        const snap = await snapshotInTransaction(client, s)
        const { rows: requests } = await client.query(
          `
      SELECT q.id,q.reference,q.terms,q.outcome,q.order_id,q.received_at,b.attempt
      FROM requests q LEFT JOIN browser_attempts b ON b.request_id=q.id
      WHERE q.run_id=$1 ORDER BY q.id`,
          [run],
        )
        const {
          rows: [hold],
        } = await client.query(
          'SELECT held_request,hold_started FROM exercises WHERE run_id=$1 AND scenario=$2',
          [run, mode],
        )
        return ok({ ...snap, scenario: mode, requests, ...hold })
      },
      readers[mode],
      'inspection',
    )
  if (!post && action === 'snapshot') return ok(await snapshot(s, db))
  if (!post && action === 'orders') {
    const ref = url.searchParams.get('reference')
    if (!ref) throw new Problem(400, 'Reference required')
    return ok(await lookup(s, ref, db))
  }
  throw new Problem(405, 'Method unavailable')
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  try {
    const host = req.headers.host ?? ''
    if (
      !/^(127\.0\.0\.1|localhost):[0-9]+$/.test(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      throw new Problem(403, 'Local demo only')
    if (!['GET', 'POST'].includes(req.method ?? ''))
      throw new Problem(405, 'Method unavailable')
    const url = new URL(req.url ?? '/', 'http://' + host)
    if (req.method === 'GET' && url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.end(desk)
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      await Promise.all(
        Object.values(sources).map((db) =>
          db.query('SELECT scenario FROM exercises LIMIT 1'),
        ),
      )
      return res.end('{"ready":true}')
    }
    const result = await api(req, url)
    if ('claimed' in result && result.claimed) {
      if (res.destroyed) return
      const expiry = setTimeout(() => res.destroy(), 8000)
      res.once('close', () => clearTimeout(expiry))
      return
    }
    res.writeHead(result.status).end(JSON.stringify(result.data))
  } catch (err) {
    if (!(err instanceof Problem))
      console.error(
        'Storage operation failed',
        (err as { code?: string }).code ?? 'unknown',
      )
    const e =
      err instanceof Problem
        ? err
        : new Problem(503, 'Local storage unavailable')
    res.writeHead(e.status).end(JSON.stringify({ error: e.message }))
  }
})
server.listen(4188, '0.0.0.0', () => console.log('Retry exercise ready'))

process.once('SIGTERM', () =>
  server.close(() => {
    for (const db of [...Object.values(sources), ...Object.values(readers)])
      void db.end()
  }),
)
