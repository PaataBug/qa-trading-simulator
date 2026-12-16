import { test, expect } from 'playwright/test'
import { session } from '../controls/api'
import { tradingDesk } from '../pages/trading-desk'
import { timing } from '../assertions/order-integrity'
for (const action of [
  'normal',
  'retry',
  'lookup',
  'reload-hold',
  'reload-timeout',
])
  test(action, async ({ page }, info) => {
    const s = await session()
    const normal = action === 'normal'
    if (normal) {
      await s.draft()
      Object.assign(s.conn, { reference: 'A18' })
    }
    const calls: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/orders')) calls.push(r.method())
    })
    if (['lookup', 'reload-timeout'].includes(action))
      await page.setViewportSize({ width: 390, height: 844 })
    const desk = await tradingDesk(
      page,
      s.conn,
      '/api/corrected/runs/' + s.run + '/',
      s.ledger,
    )
    const key = async (name: string) => {
      const b = page.getByRole('button', { name, exact: true })
      await b.focus()
      await expect(b).toBeFocused()
      await b.press('Enter')
    }
    const heading = (name: string) =>
      expect(page.getByRole('heading', { name })).toBeVisible({
        timeout: 10000,
      })
    await key('Submit order')
    let evidence
    if (action === 'reload-hold') {
      await expect
        .poll(async () => (await desk.capture()).browser.observed, {
          timeout: 2800,
        })
        .toBeDefined()
      await heading('Submitting…')
      evidence = (await desk.capture()).browser
      expect(evidence.observed! - evidence.calls[0].start).toBeLessThan(3000)
      await page.reload()
    } else if (!normal) {
      await heading('Confirmation missing')
      evidence = (await desk.capture()).browser
      await info.attach('timing', {
        body: JSON.stringify({ timing: timing(evidence), evidence }),
        contentType: 'application/json',
      })
      expect(timing(evidence).valid, 'INCONCLUSIVE: SQL timing').toBe(true)
      if (action === 'reload-timeout') await page.reload()
      else await key(action === 'retry' ? 'Retry order' : 'Check status')
    }
    const retry = action === 'retry'
    await heading(normal || retry ? 'Order confirmed' : 'Order found')
    expect(calls).toEqual(
      normal ? ['POST'] : retry ? ['POST', 'POST'] : ['POST', 'GET'],
    )
    const sql = await s.verify(1, 1, 100)
    expect(sql.requests.map((q) => q.outcome)).toEqual(
      retry ? ['Created', 'Replayed'] : ['Created'],
    )
    expect(sql.orders[0].reference).toBe(normal ? 'A18' : 'A17')
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await info.attach('ledger', {
      body: JSON.stringify({ calls, sql, evidence, api: await s.snapshot() }),
      contentType: 'application/json',
    })
  })
