import { compareRuns } from './check-comparison.mjs'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright'

const project = 'paata-exercise-test-' + randomUUID().slice(0, 10)
const url = 'http://127.0.0.1:4192/'
const compose = (args, input) =>
  execFileSync(
    'docker',
    [
      '--context',
      'desktop-linux',
      'compose',
      '-f',
      'compose.exercise.yaml',
      '-p',
      project,
      ...args,
    ],
    {
      input,
      encoding: 'utf8',
      timeout: 100000,
      env: { ...process.env, EXERCISE_PORT: '4192' },
      stdio: input
        ? ['pipe', 'pipe', 'inherit']
        : ['ignore', 'inherit', 'inherit'],
    },
  )
const labels = {
  defect: 'With defect',
  corrected: 'Corrected',
  hidden: 'Hidden duplicate',
}
const modes = Object.keys(labels)
const terms = {
  side: 'Buy',
  instrument: 'SIM-A',
  kind: 'Market',
  quantity: 100,
}
const ticket = { ...terms, reference: 'A17' }
const report = {
  checkedAt: new Date().toISOString(),
  runs: [],
  inconclusive: [],
  controls: [],
}
const save = () =>
  writeFile(
    'review/comparison/exercise-results.json',
    JSON.stringify(report, null, 2),
  )
function sql(mode, query, admin = false) {
  assert(modes.includes(mode))
  return compose(
    [
      'exec',
      '-T',
      ...(admin ? ['-u', 'postgres'] : []),
      mode,
      'psql',
      '-X',
      '-qtA',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      admin ? 'postgres' : 'order_desk',
      '-d',
      'order_lab',
    ],
    query,
  ).trim()
}
function ledger(mode, run) {
  assert.match(run, /^[0-9a-f-]{36}$/)
  return JSON.parse(
    sql(
      mode,
      `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
 SELECT json_build_object('run',r.id,'account',r.account,'scenario',e.scenario,'archived',r.archived_at,
 'held',e.held_request,'holdStarted',e.hold_started,
 'requests',(SELECT coalesce(json_agg((to_jsonb(q)||jsonb_build_object('attempt',b.attempt)) ORDER BY q.id),'[]') FROM requests q LEFT JOIN browser_attempts b ON b.request_id=q.id WHERE q.run_id=r.id),
 'orders',(SELECT coalesce(json_agg(o ORDER BY o.id),'[]') FROM orders o WHERE o.run_id=r.id),
 'fills',(SELECT coalesce(json_agg(f ORDER BY f.id),'[]') FROM executions f WHERE f.run_id=r.id),
 'position',p.net,'signedFills',(SELECT coalesce(sum(CASE WHEN o.side='Buy' THEN f.quantity ELSE -f.quantity END),0)
 FROM executions f JOIN orders o ON o.run_id=f.run_id AND o.id=f.order_id WHERE f.run_id=r.id),
 'open',(SELECT coalesce(sum(quantity-filled),0) FROM orders WHERE run_id=r.id))
 FROM runs r JOIN exercises e ON e.run_id=r.id JOIN positions p ON p.run_id=r.id WHERE r.id='${run}';
 COMMIT;`,
    ),
  )
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const title = (p, name) =>
  p.getByRole('heading', { name, exact: true }).waitFor()
const capture = (p, name) =>
  p.screenshot({
    path: 'review/comparison/exercise-' + name + '.png',
    fullPage: true,
  })
const fits = async (p) =>
  assert(
    await p.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        [...document.querySelectorAll('button,input,td')].every(
          (n) => n.getBoundingClientRect().right <= innerWidth + 1,
        ),
    ),
  )
async function open(browser, mode, width = 1366) {
  const p = await browser.newPage({ viewport: { width, height: 900 } })
  p.setDefaultTimeout(8500)
  await p.goto(url)
  await title(p, 'Ready to submit')
  if (mode !== 'defect') {
    await button(p, labels[mode]).click()
    await p
      .locator('.scenarios [aria-pressed=true]')
      .filter({ hasText: labels[mode] })
      .waitFor()
    await button(p, 'Submit order').waitFor()
  }
  await fits(p)
  return p
}
// Cross-check the interactive observer independently. All timing uses the browser's clock.
// psql runs outside the app and cannot change the page or release the held response.
async function observe(p, mode, run) {
  await p.exposeFunction('committedRead', () => ledger(mode, run))
  await p.evaluate(() => {
    const original = window.fetch.bind(window)
    const trace = (window.trace = { calls: [] })
    window.fetch = async (url, opts) => {
      if (!url.endsWith('/orders') || opts.method !== 'POST')
        return original(url, opts)
      const call = {
        url,
        ticket: JSON.parse(opts.body),
        start: performance.now(),
      }
      trace.calls.push(call)
      if (trace.calls.length === 1) {
        opts.signal.addEventListener(
          'abort',
          () => {
            call.abort = performance.now()
            call.reason = opts.signal.reason.name
          },
          { once: true },
        )
        const poll = async () => {
          const before = await window.committedRead()
          if (before.holdStarted) {
            trace.observed = performance.now()
            trace.before = before
          } else if (!opts.signal.aborted) setTimeout(poll, 65)
        }
        setTimeout(poll, 110)
      }
      try {
        const response = await original(url, opts)
        call.status = response.status
        return response
      } catch (e) {
        call.error = e.name
        throw e
      }
    }
  })
}
function verifyLedger(d, mode, retry) {
  const duplicate = retry && mode !== 'corrected'
  const filled = duplicate && mode === 'defect' ? 200 : 100
  assert.equal(d.account, 'A')
  assert.equal(d.scenario, mode)
  assert.equal(d.requests.length, retry ? 2 : 1)
  assert.equal(d.held, d.requests[0].id)
  assert(d.holdStarted)
  assert.equal(d.orders.length, duplicate ? 2 : 1)
  assert.equal(new Set(d.orders.map((o) => o.id)).size, d.orders.length)
  assert.equal(d.fills.length, filled / 100)
  assert.equal(d.position, filled)
  assert.equal(d.signedFills, filled)
  assert.equal(d.open, duplicate && mode === 'hidden' ? 100 : 0)
  for (const [i, q] of d.requests.entries()) {
    assert.equal(q.reference, 'A17')
    assert.deepEqual(q.terms, terms)
    assert.equal(q.run_id, d.run)
    assert.equal(q.outcome, i && !duplicate ? 'Replayed' : 'Created')
    assert.equal(q.order_id, d.orders[duplicate ? i : 0].id)
  }
  for (const [i, o] of d.orders.entries()) {
    assert.equal(o.reference, 'A17')
    assert.equal(o.account, 'A')
    assert.equal(o.run_id, d.run)
    for (const [k, v] of Object.entries(terms)) assert.equal(o[k], v)
    assert.equal(o.filled, i && mode === 'hidden' ? 0 : 100)
    assert.equal(o.outstanding, 100 - o.filled)
    assert.equal(o.state, o.filled ? 'Filled' : 'Accepted')
    assert.equal(
      d.fills
        .filter((f) => f.order_id === o.id)
        .reduce((n, f) => n + f.quantity, 0),
      o.filled,
    )
  }
}
async function comparison(browser, mode, iteration) {
  const p = await open(browser, mode)
  try {
    const run = await p.locator('.run code').getAttribute('title')
    await observe(p, mode, run)
    if (iteration === 1 && mode === 'defect') await capture(p, 'desk')
    await button(p, 'Submit order').dblclick()
    await title(p, 'Submitting…')
    assert.equal(await p.locator('#amount').count(), 0)
    await title(p, 'Confirmation missing')
    assert.equal(
      await p.locator('.actions .primary').innerText(),
      'Check status',
    )
    assert.match(await p.locator('.refresh').innerText(), /Last synced/)
    const first = await p.evaluate(() => window.trace)
    const [call] = first.calls
    assert.equal(first.calls.length, 1)
    assert.equal(call.reason, 'TimeoutError')
    assert.equal(call.error, 'TimeoutError')
    assert.equal(call.status, undefined)
    if (
      !first.before ||
      first.before.run !== run ||
      first.observed >= call.start + 3000 ||
      first.observed >= call.abort ||
      !first.before.orders.length
    ) {
      report.inconclusive.push({ mode, run, first })
      await save()
      return false
    }
    verifyLedger(first.before, mode, false)
    if (iteration === 1 && mode === 'defect') await capture(p, 'timeout')
    const extra = []
    const watch = (r) => {
      if (!r.url().endsWith('/inspection') || r.method() !== 'GET')
        extra.push(r.method())
    }
    p.on('request', watch)
    await button(p, 'Inspect QA evidence').click()
    await title(p, 'Awaiting recovery.')
    await p.locator('.proof.verified').waitFor()
    await p.locator('.step').filter({ hasText: 'Order accepted' }).click()
    assert(
      (await p.locator('.detail').innerText()).includes(
        'O-' + first.before.orders[0].id,
      ),
    )
    await p
      .locator('.step')
      .filter({ hasText: 'Browser timeout' })
      .press('Enter')
    await title(p, 'Was the order visible before timeout?')
    if (iteration === 1 && mode === 'hidden')
      await capture(p, 'inspection-timeout')
    await button(p, 'Back to desk').click()
    await title(p, 'Confirmation missing')
    assert(await button(p, 'Check status').isEnabled())
    assert(await button(p, 'Retry order').isEnabled())
    p.off('request', watch)
    assert.deepEqual(extra, [])
    await button(p, 'Retry order').dblclick()
    await title(p, mode === 'hidden' ? 'Order accepted' : 'Order confirmed')
    await p.locator('table[aria-label=Orders]').waitFor()
    const trace = await p.evaluate(() => window.trace)
    const [a, b] = trace.calls
    assert.equal(trace.calls.length, 2)
    assert.equal(a.url, b.url)
    assert(a.url.includes(run))
    assert.deepEqual(a.ticket, ticket)
    assert.deepEqual(b.ticket, ticket)
    assert.equal(b.status, mode === 'corrected' ? 200 : 201)
    assert(b.start > a.abort)
    const after = ledger(mode, run)
    verifyLedger(after, mode, true)
    assert.deepEqual(first.before.requests[0], after.requests[0])
    assert.deepEqual(first.before.orders[0], after.orders[0])
    assert.equal(first.before.holdStarted, after.holdStarted)
    assert.notEqual(after.requests[0].id, after.requests[1].id)
    const id = after.requests[1].order_id
    assert((await p.locator('.status p').innerText()).includes('O-' + id + ' '))
    assert(
      (await p.locator('.status .eyebrow').innerText()).includes(
        'R-' + after.requests[1].id,
      ),
    )
    assert.equal(await p.locator('tbody tr').count(), after.orders.length)
    if (after.orders.length === 2)
      await p.getByText('Two orders found for A17').waitFor()
    if (iteration === 1) await capture(p, mode)
    await button(p, 'QA inspection').click()
    await title(p, 'Did the retry create another order?')
    await p.locator('.proof.verified').waitFor()
    assert.deepEqual(
      await p.locator('.diff button').allTextContents(),
      after.requests.map((q) => 'O-' + q.order_id),
    )
    assert.equal(
      await p.locator('.step').count(),
      mode === 'defect' ? 8 : mode === 'hidden' ? 7 : 6,
    )
    assert((await p.locator('.diff').innerText()).includes(String(b.status)))
    const attempt = await p.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem('exercise.observations')).attempts[0],
    )
    assert.equal(attempt.id, after.requests[0].attempt)
    assert(attempt.seen < 3000 && attempt.seen < attempt.abort)
    assert(Math.abs(attempt.abort - (call.abort - call.start)) < 100)
    await fits(p)
    const verdict = mode === 'corrected' ? 'Retry case passed' : 'Hold release'
    assert.equal(await p.locator('.verdict').textContent(), verdict)
    const summary = p.locator('.totals b')
    assert.deepEqual(await summary.allTextContents(), [
      String(after.fills.reduce((n, f) => n + f.quantity, 0)),
      String(after.open),
      '+' + after.position,
    ])
    assert.equal(
      await p.locator('.decision tbody tr').count(),
      after.orders.length,
    )
    if (iteration === 1) await capture(p, 'inspection-' + mode)
    await button(p, 'Show checks').click()
    const checks = await p.locator('#checks').innerText()
    assert.match(checks, /1 visible receipt/)
    assert.match(checks, /2 submissions for A17/)
    assert.equal(await p.locator('#checks .warning').count(), 0)
    if (mode === 'hidden' && iteration === 1) await capture(p, 'checks')
    await button(p, 'Hide checks').click()
    if (mode === 'corrected' && iteration === 1) {
      await p.route('**/inspection', (r) => r.abort(), { times: 1 })
      await button(p, 'Refresh evidence').click()
      await p.getByText(/Stale evidence/).waitFor()
      assert.equal(await p.locator('.verdict').textContent(), 'Inconclusive')
      await button(p, 'Refresh evidence').click()
      await p.locator('.proof.verified').waitFor()
      assert.equal(await p.locator('.verdict').textContent(), verdict)
    }
    if (mode === 'hidden' && iteration === 1) {
      await p.setViewportSize({ width: 390, height: 844 })
      await fits(p)
      await capture(p, 'inspection-phone')
      await p.setViewportSize({ width: 1366, height: 900 })
      await p.route('**/inspection', (r) => r.abort(), { times: 1 })
      await button(p, 'Refresh evidence').click()
      await p.getByText(/Stale evidence/).waitFor()
      assert.equal(await p.locator('.verified').count(), 0)
      await button(p, 'Refresh evidence').click()
      await p.locator('.proof.verified').waitFor()
    }
    await p.locator('.decision .orderLink').last().click()
    await title(p, 'What did the server accept?')
    assert((await p.locator('.detail').innerText()).includes('O-' + id))
    await p.locator('.step').filter({ hasText: 'Retry order' }).click()
    await p.locator('.diff button').last().click()
    await title(p, 'What did the server accept?')
    assert((await p.locator('.detail').innerText()).includes('O-' + id))
    await button(p, 'Trading desk').click()
    await button(p, 'Executions').click()
    assert.equal(await p.locator('tbody tr').count(), after.fills.length)
    await button(p, 'Position').click()
    assert.deepEqual(await p.locator('tbody td').allTextContents(), [
      'SIM-A',
      String(after.open),
      String(after.position),
      '+' + after.position,
    ])
    await button(p, 'Refresh').click()
    await title(p, 'Order found')
    await p.reload()
    await title(p, 'Order found')
    assert.equal(await p.locator('tbody tr').count(), after.orders.length)
    assert((await p.locator('.status p').innerText()).includes('O-' + id + ' '))
    for (const o of after.orders) {
      await button(p, 'Check order O-' + o.id).click()
      await p
        .locator('.status p')
        .filter({ hasText: 'Order O-' + o.id + ' ' })
        .waitFor()
    }
    assert.deepEqual(ledger(mode, run), after)
    const info = {
      mode,
      iteration,
      run,
      interactive: attempt,
      observedMs: Math.round(first.observed - call.start),
      timeoutMs: Math.round(call.abort - call.start),
      ...trace,
      after,
      oneOrderPerIntent: after.orders.length === 1,
    }
    report.runs.push(info)
    await save()
    console.log(
      mode,
      iteration,
      run.slice(0, 8),
      info.observedMs,
      info.timeoutMs,
      after.orders.map((o) => o.id),
      after.position,
      after.open,
    )
    return true
  } finally {
    await p.close()
  }
}
async function recovery(engine, mode, width, action) {
  const b = await engine.launch()
  try {
    const p = await open(b, mode, width)
    const run = await p.locator('.run code').getAttribute('title')
    const posts = []
    p.on('request', (r) => {
      if (r.url().endsWith('/orders') && r.method() === 'POST')
        posts.push(r.postDataJSON())
    })
    await button(p, 'Submit order').click()
    await title(p, 'Confirmation missing')
    await fits(p)
    if (action === 'reload') await p.reload()
    if (action === 'check') await button(p, 'Check status').click()
    if (action === 'retry') await button(p, 'Retry order').click()
    await title(p, action === 'retry' ? 'Order accepted' : 'Order found')
    await fits(p)
    if (width === 390) await capture(p, 'phone')
    await button(p, 'QA inspection').click()
    await p.locator('.proof.verified').waitFor()
    await fits(p)
    if (width === 390) await capture(p, 'repeat-' + engine.name())
    if (action !== 'retry') {
      await title(p, 'What did the lookup return?')
      assert.equal(await p.locator('.verdict').textContent(), 'Recovered')
      assert.match(await p.locator('.reason').innerText(), /untested/)
    }
    await button(p, 'Back to desk').click()
    const before = ledger(mode, run)
    verifyLedger(before, mode, action === 'retry')
    assert.equal(posts.length, action === 'retry' ? 2 : 1)
    await button(p, 'New run').click()
    await title(p, 'Ready to submit')
    const next = await p.locator('.run code').getAttribute('title')
    assert.notEqual(next, run)
    assert(ledger(mode, run).archived)
    assert.equal(ledger(mode, next).orders.length, 0)
    const note = [engine.name(), mode, width, action, 'fresh run'].join(' ')
    report.controls.push(note)
    console.log(note)
  } finally {
    await b.close()
  }
}
async function api(mode, account = 'A') {
  const res = await fetch(url + 'api/exercises', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario: mode, account }),
  })
  const { run, token } = await res.json()
  async function call(
    path,
    body,
    status = 200,
    deadline = 2400,
    target = run,
    scenario = mode,
  ) {
    const r = await fetch(
      url + 'api/' + scenario + '/runs/' + target + '/' + path,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Demo-Session': token,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(deadline),
      },
    )
    assert.equal(r.status, status)
    return r.json()
  }
  return { run, call }
}
async function controls(browser) {
  for (const mode of modes) {
    const { run, call } = await api(mode)
    await call('orders', { ...ticket, scenario: 'hidden' }, 422)
    await call('orders', { ...ticket, quantity: 0 }, 422)
    assert.deepEqual(await call('orders?reference=A17'), { orders: [] })
    assert.equal(ledger(mode, run).held, null)
    const next = await call('drafts', {}, 201)
    assert.equal(next.reference, 'A18')
    await call('orders', { ...ticket, ...next }, 201)
    await call('orders', { ...ticket, ...next }, 200)
    assert.equal(ledger(mode, run).held, null)
    const other = await api(mode, 'B')
    const held = assert.rejects(call('orders', ticket, 201, 1600), {
      name: 'TimeoutError',
    })
    await other.call('orders', { ...ticket, reference: 'B17' }, 201)
    const another = await api(mode)
    assert.equal((await another.call('snapshot')).orders.length, 0)
    const before = ledger(mode, run)
    assert(before.holdStarted)
    assert.equal(before.position, 200)
    const result = await call('orders?reference=A17')
    assert.equal(result.orders.length, 1)
    await call('orders', { ...ticket, quantity: 101 }, 409)
    await call('orders', { ...ticket, side: 'Sell' }, 409)
    await held
    const after = ledger(mode, run)
    assert.equal(after.orders.length, 2)
    assert.equal(after.holdStarted, before.holdStarted)
    const otherRun = ledger(mode, other.run)
    assert.equal(otherRun.held, null)
    assert.equal(otherRun.position, 100)
    await call('finish', {})
    const archived = await call('inspection')
    assert.equal(archived.run, run)
    assert.equal(archived.account, 'A')
    assert.equal(archived.orders.length, 2)
    assert(!JSON.stringify(archived).includes('session_id'))
    await call('snapshot', undefined, 409)
    await call('orders?reference=A17', undefined, 409)
    for (const action of ['orders', 'drafts', 'finish'])
      await call(action, action === 'orders' ? ticket : {}, 409)
    await call('inspection', {}, 405)
    await other.call('inspection', undefined, 401, 2400, run)
    await another.call('inspection', undefined, 401, 2400, run)
    await call(
      'inspection',
      undefined,
      401,
      2400,
      run,
      mode === 'hidden' ? 'corrected' : 'hidden',
    )
    assert.deepEqual(ledger(mode, run), {
      ...after,
      archived: ledger(mode, run).archived,
    })
    report.controls.push(
      mode +
        ' validation, A18, conflicts, account B, separate run and lookup during hold',
    )
  }
  // Force a statement failure after the staged order and fill, only on a throwaway test database.
  const p = await open(browser, 'defect', 1024)
  const run = await p.locator('.run code').getAttribute('title')
  assert.match(run, /^[0-9a-f-]{36}$/)
  sql(
    'defect',
    `ALTER TABLE exercises ADD CONSTRAINT force_rollback CHECK (run_id <> '${run}' OR held_request IS NULL);`,
    true,
  )
  try {
    await button(p, 'Submit order').click()
    await title(p, 'Status unresolved')
    await p.getByRole('alert').waitFor()
    const failed = ledger('defect', run)
    assert.equal(failed.held, null)
    assert.equal(failed.requests.length, 0)
    assert.equal(failed.orders.length, 0)
    assert.equal(failed.fills.length, 0)
    assert.equal(failed.position, 0)
    await button(p, 'Check status').click()
    await p.getByText(/No order is visible/).waitFor()
    assert.equal(await button(p, 'Retry order').count(), 0)
  } finally {
    sql('defect', 'ALTER TABLE exercises DROP CONSTRAINT force_rollback;', true)
  }
  const sendAgain = () =>
    p.evaluate(async (ticket) => {
      const { conn: c } = JSON.parse(sessionStorage.getItem('exercise.current'))
      try {
        await fetch('/api/' + c.scenario + '/runs/' + c.run + '/orders', {
          method: 'POST',
          body: JSON.stringify(ticket),
          headers: {
            'Content-Type': 'application/json',
            'X-Demo-Session': c.token,
          },
          signal: AbortSignal.timeout(1200),
        })
        return 'delivered'
      } catch (e) {
        return e.name
      }
    }, ticket)
  assert.equal(await sendAgain(), 'TimeoutError')
  verifyLedger(ledger('defect', run), 'defect', false)
  await button(p, 'Check status').click()
  await title(p, 'Order found')
  await p.route('**/orders?reference=*', (r) => r.abort(), { times: 1 })
  await button(p, 'Refresh').click()
  await p.getByRole('alert').waitFor()
  assert.match(await p.locator('.refresh').innerText(), /Last synced/)
  assert.equal(await p.locator('tbody tr').count(), 1)
  await button(p, 'Refresh').click()
  await p.getByRole('alert').waitFor({ state: 'hidden' })
  await button(p, 'New run').click()
  await title(p, 'Ready to submit')
  await p.route('**/orders', (r) => r.abort(), { times: 1 })
  await button(p, 'Submit order').click()
  await title(p, 'Status unresolved')
  await p.getByRole('alert').waitFor()
  assert.equal(await button(p, 'Retry order').count(), 0)
  await p.close()
  report.controls.push(
    'Rollback before commit, zero matches, trigger survives, failed refresh, disconnected submit',
  )
  console.log('API, isolation, rollback and stale read controls passed')
}

await mkdir('review/comparison', { recursive: true })
try {
  compose(['up', '-d', '--wait', '--wait-timeout', '80'])
  const b = await chromium.launch()
  try {
    await compareRuns(b, { open, button, title, capture, fits, ledger, report })
    await save()
    for (const mode of modes) {
      for (let i = 1; i <= 2; i++) {
        if (!(await comparison(b, mode, i)))
          assert(await comparison(b, mode, i), 'Repeat inconclusive')
      }
    }
    const missing = await open(b, 'hidden')
    await missing.route('**/inspection', (r) => r.abort())
    await button(missing, 'Submit order').click()
    await title(missing, 'Confirmation missing')
    await missing.unroute('**/inspection')
    await button(missing, 'QA inspection').click()
    await missing.getByText(/Timing unverified/).waitFor()
    await button(missing, 'Back to desk').click()
    await button(missing, 'Retry order').click()
    await title(missing, 'Order accepted')
    await button(missing, 'QA inspection').click()
    await title(missing, 'Did the retry create another order?')
    assert.equal(
      await missing.locator('.verdict').textContent(),
      'Hold release',
    )
    assert.match(await missing.locator('.reason').innerText(), /unverified/)
    await missing.close()
    await controls(b)
    await recovery(firefox, 'defect', 1024, 'check')
    await recovery(webkit, 'corrected', 390, 'check')
    await recovery(chromium, 'defect', 320, 'reload')
    await recovery(chromium, 'hidden', 390, 'retry')
    await save()
  } finally {
    await b.close()
  }
  await save()
} finally {
  compose(['down', '--volumes'])
}
