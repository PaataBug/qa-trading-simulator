import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readLedger } from '../database/order-evidence'

export async function explore(record: (name: string, data: unknown) => void) {
  const browser = await chromium.launch()
  try {
    for (const variant of [
      'double-click',
      'reload-during-hold',
      'history-after-timeout',
      'lookup-after-timeout',
    ]) {
      const p = await browser.newPage()
      try {
        p.setDefaultTimeout(12000)
        const root = 'http://127.0.0.1:4194/'
        await p.route(root + 'start', (r) =>
          r.fulfill({
            contentType: 'text/html',
            body: '<a href="/">Open desk</a>',
          }),
        )
        await p.goto(root + 'start')
        await p.getByRole('link').click()
        const button = (name: string) =>
          p.getByRole('button', { name, exact: true })
        const heading = (name: string) =>
          p.getByRole('heading', { name, exact: true }).waitFor()
        await heading('Ready to submit')
        await button('Corrected').click()
        await p
          .locator('.scenarios [aria-pressed=true]')
          .filter({ hasText: 'Corrected' })
          .waitFor()
        await heading('Ready to submit')
        const run = (await p.locator('.run code').getAttribute('title'))!
        const calls: string[] = []
        p.on('request', (r) => {
          if (r.method() === 'POST' && r.url().endsWith('/orders'))
            calls.push(r.postDataJSON().reference)
        })
        const visibleHold = p.waitForResponse(
          async (r) =>
            r.url().endsWith('/inspection') &&
            r.ok() &&
            !!(await r.json()).hold_started,
        )
        const send = button('Submit order')
        if (variant === 'double-click') await send.dblclick()
        else await send.click()
        await visibleHold
        let boundary = ''
        if (variant === 'reload-during-hold') {
          await heading('Submitting…')
          boundary = 'hold observed while Submitting'
          await p.reload()
          await heading('Order found')
        } else {
          await heading('Confirmation missing')
          boundary = 'Confirmation missing'
          if (variant === 'double-click') {
            await button('Retry order').dblclick()
            await heading('Order confirmed')
          } else if (variant === 'history-after-timeout') {
            await p.goBack()
            await p.getByRole('link').waitFor()
            await p.goForward()
            await p
              .getByRole('heading', {
                name: /^(Order found|Confirmation missing)$/,
              })
              .waitFor()
          } else {
            await button('Check status').click()
            await heading('Order found')
          }
        }
        const outcome = await p.locator('#outcome').innerText()
        const sql = await readLedger('corrected', run)
        record('explore-' + variant, {
          variant,
          run,
          boundary,
          outcome,
          calls,
          sql,
        })
        assert.equal(await p.locator('.run code').getAttribute('title'), run)
        assert.equal(calls.length, variant === 'double-click' ? 2 : 1)
        assert.equal(sql.requests.length, calls.length)
        assert.equal(sql.orders.length, 1)
        assert.equal(sql.fills.length, 1)
        assert.equal(sql.net, 100)
      } finally {
        await p.close()
      }
    }
  } finally {
    await browser.close()
  }
}
