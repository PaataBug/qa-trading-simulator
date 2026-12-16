import { createServer, type IncomingMessage } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  Problem,
  active,
  nextDraft,
  reset,
  submit,
  snapshot,
  lookup,
  pool,
  type Body,
  type Scope,
} from './store'
const desk = readFileSync('index.html')
const sessions = new Map<
  string,
  { account: Scope['account']; expires: number }
>()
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
async function api(req: IncomingMessage, url: URL) {
  const post = req.method === 'POST'
  const data = post ? await body(req) : {}
  if (post && url.pathname === '/api/demo/sessions') {
    const account = data.account
    if (account !== 'A' && account !== 'B')
      throw new Problem(422, 'Unknown persona')
    const s = await active(account)
    for (const [id, v] of sessions)
      if (v.expires <= Date.now()) sessions.delete(id)
    const token = randomUUID()
    sessions.set(token, { account, expires: Date.now() + 86400000 })
    return ok({ ...s, token }, 201)
  }
  const match =
    /^\/api\/runs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(orders|drafts|reset|snapshot)$/.exec(
      url.pathname,
    )
  if (!match) throw new Problem(404, 'Unknown route')
  const persona = sessions.get(String(req.headers['x-demo-session'] || ''))
  if (!persona || persona.expires <= Date.now())
    throw new Problem(401, 'Reconnect to the demo')
  const s = { run: match[1], account: persona.account }
  if (post && match[2] === 'drafts') return ok(await nextDraft(s), 201)
  if (post && match[2] === 'reset') return ok(await reset(s), 201)
  if (post && match[2] === 'orders') return submit(s, data)
  if (!post && match[2] === 'snapshot') return ok(await snapshot(s))
  if (!post && match[2] === 'orders') {
    const ref = url.searchParams.get('reference')
    if (!ref) throw new Problem(400, 'Reference required')
    return ok(await lookup(s, ref))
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
      await pool.query('SELECT revision FROM runs LIMIT 1')
      return res.end('{"ready":true}')
    }
    const result = await api(req, url)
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
server.listen(4188, '0.0.0.0', () => console.log('Order lab ready'))
process.once('SIGTERM', () => server.close(() => void pool.end()))
