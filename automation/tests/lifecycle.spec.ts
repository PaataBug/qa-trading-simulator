import { apiPrecision } from '../api/orders.client'
import { test, expect, type Page } from 'playwright/test'
import { session } from '../controls/api'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { tradingDesk } from '../pages/trading-desk'
type Session = Awaited<ReturnType<typeof session>>
async function step(s: Session, action: string, id = 0) {
  const script = await build({
    entryPoints: ['automation/controls/stage.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['pg-native'],
    write: false,
  })
  execFileSync(
    'docker',
    [
      '--context',
      process.env.LAB_CONTEXT || 'desktop-linux',
      'compose',
      '-f',
      'compose.exercise.yaml',
      '-p',
      process.env.RETRY_PROJECT!,
      'exec',
      '-T',
      'desk',
      'node',
      '-',
      s.run,
      action,
      String(id),
    ],
    { input: script.outputFiles[0].contents, timeout: 20000 },
  )
}
async function open(page: Page, s: Session) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(
    (conn) =>
      sessionStorage.setItem(
        'exercise.current',
        JSON.stringify({
          conn: { ...conn, reference: 'A18' },
          sent: true,
          amount: '100',
          side: 'Buy',
        }),
      ),
    s.conn,
  )
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Order found' })).toBeVisible()
}
async function check(page: Page) {
  const control = page.getByRole('button', { name: 'Check status' })
  await control.focus()
  await expect(control).toBeFocused()
  await control.press('Enter')
  await expect(control).toBeEnabled()
}
test('Retry after explicit rejection', async ({ page }, info) => {
  const s = await session()
  await tradingDesk(
    page,
    s.conn,
    '/api/corrected/runs/' + s.run + '/',
    s.ledger,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  // Force the same unreserved reference at the transport boundary on both attempts.
  await page.route('**/orders', (route) =>
    route.continue({
      postData: JSON.stringify({
        ...route.request().postDataJSON(),
        reference: 'A99',
      }),
    }),
  )
  for (let i = 0; i < 2; i++) {
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/orders') && r.status() === 422,
    )
    await page.getByRole('button', { name: 'Submit order' }).press('Enter')
    await response
    await expect(
      page.getByRole('heading', { name: 'Order rejected' }),
    ).toBeFocused()
  }
  const sql = await s.verify(0, 0, 0)
  expect(sql.requests.map((q) => [q.reference, q.outcome])).toEqual([
    ['A99', 'Rejected'],
    ['A99', 'Rejected'],
  ])
  expect(sql.requests[0].terms).toEqual(sql.requests[1].terms)
  await info.attach('ledger', {
    body: JSON.stringify(sql),
    contentType: 'application/json',
  })
})
test('Partial fill then cancel twice', async ({ page }, info) => {
  const s = await session()
  await s.draft()
  await step(s, 'pending')
  const id = (await s.verify(1, 0, 0, 100)).orders[0].id
  await step(s, '40', id)
  const before = await s.verify(1, 1, 40, 60)
  await open(page, s)
  const status = page.locator('.status p')
  await expect(status).toContainText('40 filled, 60 open')
  await info.attach('before', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
  for (let i = 0; i < 2; i++) {
    const r = await s.request('cancel', { id })
    expect(r.status).toBe(200)
    expect(r.data.order).toMatchObject({
      id,
      quantity: 100,
      filled: 40,
      cancelled: 60,
      outstanding: 0,
      state: 'Cancelled',
    })
    if (!i) {
      await check(page)
      await expect(status).toContainText('60 cancelled, 0 open')
      await info.attach('after', {
        body: await page.screenshot(),
        contentType: 'image/png',
      })
    }
  }
  const after = await s.verify(1, 1, 40)
  const snap = await s.snapshot()
  expect(snap.orders).toEqual(apiPrecision(after.orders))
  await s.request('cancel', { id })
  expect(await s.ledger()).toEqual(after)
  expect((await s.snapshot()).revision).toBe(snap.revision)
  await info.attach('ledger', {
    body: JSON.stringify({ before, after }),
    contentType: 'application/json',
  })
})
for (const width of [390, 1280])
  test(
    'Older pending snapshot after final fill ' + width,
    async ({ page }, info) => {
      const s = await session()
      await s.draft()
      await step(s, 'pending')
      const pending = await s.verify(1, 0, 0, 100)
      const old = await s.snapshot()
      await open(page, s)
      await page.setViewportSize({ width, height: 820 })
      const status = page.locator('.status p')
      await expect(status).toContainText('Pending')
      for (const q of ['40', '60']) await step(s, q, pending.orders[0].id)
      await check(page)
      await expect(status).toContainText('100 filled, 0 open')
      const final = await s.verify(1, 2, 100)
      let delivered = false
      await page.route('**/snapshot', async (route) => {
        delivered = true
        await route.fulfill({ json: old })
      })
      await check(page)
      await expect.poll(() => delivered).toBe(true)
      await expect(status).toContainText('100 filled, 0 open')
      await expect(
        page.getByRole('button', { name: 'Check status' }),
      ).toBeEnabled()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy()
      await info.attach('ledger', {
        body: JSON.stringify({ pending, final }),
        contentType: 'application/json',
      })
    },
  )
