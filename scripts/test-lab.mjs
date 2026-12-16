import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright'

// Only the throwaway project created by this invocation is removed.
const project = 'paata-order-lab-test-' + randomUUID().slice(0, 12)
const compose = (args, input) =>
  execFileSync(
    'docker',
    ['--context', 'desktop-linux', 'compose', '-p', project, ...args],
    {
      env: { ...process.env, ORDER_LAB_MODE: 'test', ORDER_LAB_PORT: '4191' },
      input,
      encoding: 'utf8',
      timeout: 100000,
      stdio: input
        ? ['pipe', 'pipe', 'inherit']
        : ['ignore', 'inherit', 'inherit'],
    },
  )
const url = 'http://127.0.0.1:4191/'
const up = () => compose(['up', '-d', '--wait', '--wait-timeout', '75'])
async function session(account = 'A') {
  const r = await fetch(url + 'api/demo/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account }),
  })
  assert.equal(r.status, 201)
  const { run, token } = await r.json()
  return async (path, params) => {
    const r = await fetch(url + 'api/runs/' + run + '/' + path, {
      method: params ? 'POST' : 'GET',
      headers: { 'X-Demo-Session': token, 'Content-Type': 'application/json' },
      body: params ? JSON.stringify(params) : undefined,
    })
    assert.ok(r.ok, path + ' ' + r.status)
    return r.json()
  }
}
async function fits(p) {
  const errors = await p.evaluate(() => {
    const problems = []
    if (document.documentElement.scrollWidth > innerWidth + 1)
      problems.push('Page overflow')
    const controls = Array.from(
      document.querySelectorAll('input,button,select,h1,h2,td'),
    ).filter((el) => el.getClientRects().length)
    controls.forEach((el, i) => {
      const a = el.getBoundingClientRect()
      if (a.left < -1 || a.right > innerWidth + 1) problems.push(el.innerText)
      if (!el.matches('input,button,select')) return
      for (const other of controls.slice(i + 1)) {
        if (!other.matches('input,button,select')) continue
        const b = other.getBoundingClientRect()
        if (
          a.left < b.right - 1 &&
          b.left < a.right - 1 &&
          a.top < b.bottom - 1 &&
          b.top < a.bottom - 1
        )
          problems.push('Overlap ' + other.innerText)
      }
    })
    return problems
  })
  assert.deepEqual(errors, [])
}
async function browserChecks(engine) {
  const browser = await engine.launch()
  const errors = []
  try {
    const p = await browser.newPage({ viewport: { width: 1024, height: 820 } })
    p.setDefaultTimeout(6500)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (!r.url().startsWith(url)) errors.push('Unexpected external request')
    })
    const $ = (s) => p.locator(s)
    const b = (name) => p.getByRole('button', { name, exact: true })
    const click = (name) => b(name).click()
    const heading = (name) =>
      p.getByRole('heading', { name, exact: true }).waitFor()
    const shot = async (name) => {
      if (engine === chromium)
        await p.screenshot({
          path: 'review/lab-' + name + '.png',
          fullPage: true,
        })
    }
    const resize = async (width) => {
      await p.setViewportSize({ width, height: 820 })
      await fits(p)
    }
    const reset = async () => {
      await click('Reset Account A')
      const response = p.waitForResponse(
        (r) => r.url().endsWith('/reset') && r.status() === 201,
      )
      await click('Start new run')
      await response
      await $('button[type=submit]:enabled').waitFor()
      await heading('Ready to submit')
    }
    await p.goto(url)
    await reset()
    await shot('desk')
    const ref = await $('dl code').innerText()
    assert.equal(ref, 'A17')
    const other = await browser.newPage()
    await other.goto(url)
    assert.equal(await other.locator('dl code').innerText(), 'A18')
    for (const w of [320, 360, 390, 768, 1024, 1440]) await resize(w)
    await resize(390)
    await shot('phone')
    await $('#amount').fill('0')
    await click('Submit order')
    await $('#qty-error').waitFor()
    await $('#amount').fill('100')
    await $('#amount').press('Enter')
    await heading('Order confirmed')
    const id = await $('.status p').innerText()
    assert.match(id, /100 accepted, 100 filled, 0 open/)
    await p.reload()
    await heading('Order confirmed')
    assert.equal(await $('.status p').innerText(), id)
    await click('Check status')
    await heading('Order found')
    await click('Position')
    assert.equal(await $('td').last().innerText(), '+100')
    await click('Orders')
    await fits(p)
    assert.equal(await $('tbody tr').count(), 1)
    await click('Executions')
    await fits(p)
    assert.equal(await $('tbody tr').count(), 1)
    await b('New order').dblclick()
    await heading('Ready to submit')
    assert.equal(await $('dl code').innerText(), 'A19')
    await click('Sell')
    await $('#amount').fill('40')
    await b('Submit order').dblclick()
    await heading('Order confirmed')
    await click('Position')
    assert.equal(await $('td').last().innerText(), '+60')
    await resize(1024)
    await click('Orders')
    await shot('orders')
    await $('select').selectOption('B')
    await heading('Ready to submit')
    assert.equal(
      await $('dl code')
        .innerText()
        .then((x) => x[0]),
      'B',
    )
    await click('Position')
    assert.equal(await $('td').last().innerText(), '0')
    await $('select').selectOption('A')
    await heading('Order confirmed')
    await click('Position')
    await p.route('**/snapshot', (route) => route.abort())
    await click('Refresh')
    await $('.offline').waitFor()
    assert.equal(await $('td').last().innerText(), '+60')
    assert.match(await $('.offline').innerText(), /Last synced/)
    await p.unroute('**/snapshot')
    await click('Reconnect')
    await $('.offline').waitFor({ state: 'hidden' })
    await reset()
    await other.getByRole('button', { name: 'Submit order' }).click()
    await other.locator('.offline').waitFor()
    assert.equal((await (await session())('snapshot')).orders.length, 0)
    await other.close()
    assert.deepEqual(errors, [])
    console.log('Desk passed in ' + engine.name())
  } finally {
    await browser.close()
  }
}
await mkdir('review', { recursive: true })
try {
  up()
  const bundle = await build({
    entryPoints: ['lab/checks.ts'],
    write: false,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['pg-native'],
  })
  const results = JSON.parse(
    compose(
      ['exec', '-T', 'desk', 'node', '-'],
      bundle.outputFiles[0].contents,
    ),
  )
  console.log('API, staged fills, rollback and independent SQL checks passed')
  for (const engine of [chromium, firefox, webkit]) await browserChecks(engine)
  const a = await session()
  const { reference } = await a('drafts', {})
  await a('orders', {
    reference,
    instrument: 'SIM-A',
    kind: 'Market',
    quantity: 100,
    side: 'Buy',
  })
  const before = await a('snapshot')
  assert.equal(before.position.net, '100')
  compose(['stop'])
  up()
  const after = await (await session())('snapshot')
  assert.equal(before.run, after.run)
  for (const field of [
    'orders',
    'executions',
    'events',
    'position',
    'revision',
  ])
    assert.deepEqual(before[field], after[field])
  console.log('PostgreSQL and API restart retained the same run and execution')
  await writeFile(
    'review/lab-results.json',
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        browsers: ['Chromium', 'Firefox', 'WebKit'],
        restart: {
          sameRun: true,
          orderId: after.orders[0].id,
          position: after.position,
        },
        ...results,
      },
      null,
      2,
    ),
  )
} finally {
  compose(['down', '--volumes'])
}
