import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium, firefox, webkit } from 'playwright'
import { serve } from '../scripts/serve.mjs'

let server, url
before(async () => {
  server = serve(0, 'desk')
  await once(server, 'listening')
  url = 'http://127.0.0.1:' + server.address().port + '/'
})
after(() => server.close())

async function layout(page) {
  const issues = await page.evaluate(() => {
    const list = []
    if (document.documentElement.scrollWidth > innerWidth + 1)
      list.push('page overflow')
    const boxes = [
      ...document.querySelectorAll('button,select,input,td,h1,h2'),
    ].filter((e) => e.getClientRects().length)
    for (const el of boxes) {
      const r = el.getBoundingClientRect()
      if (r.left < -1 || r.right > innerWidth + 1) list.push(el.textContent)
    }
    const fields = boxes.filter((el) => el.matches('button,input,select'))
    fields.forEach((el, i) => {
      const a = el.getBoundingClientRect()
      for (const next of fields.slice(i + 1)) {
        const b = next.getBoundingClientRect()
        if (
          a.left < b.right - 1 &&
          b.left < a.right - 1 &&
          a.top < b.bottom - 1 &&
          b.top < a.bottom - 1
        )
          list.push([el.textContent, next.textContent])
      }
    })
    return list
  })
  assert.deepEqual(issues, [])
}

for (const engine of [chromium, firefox, webkit]) {
  test(
    engine.name() + ' • trading desk preview and recovery controls',
    async (t) => {
      const b = await engine.launch()
      t.after(() => b.close())
      const p = await b.newPage()
      p.setDefaultTimeout(5500)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('request', (r) => {
        if (r.method() !== 'GET' || r.url() !== url)
          errors.push(r.method() + ' ' + r.url())
      })
      const $ = (s) => p.locator(s)
      const button = (name) => p.getByRole('button', { name, exact: true })
      const click = (name) => button(name).click()
      const title = (name) =>
        p.getByRole('heading', { name, exact: true }).waitFor()
      const capture = async (name) => {
        if (engine === chromium && process.env.CAPTURE)
          await p.screenshot({
            path: 'review/desk-' + name + '.png',
            fullPage: true,
          })
      }
      const resize = async (width) => {
        await p.setViewportSize({ width, height: width > 800 ? 840 : 844 })
        await layout(p)
      }
      await p.goto(url)
      await title('Ready to submit')
      assert.equal(await $('#amount').inputValue(), '100')
      for (const width of [1440, 1024, 820, 768, 390, 360, 320]) {
        await resize(width)
        if ([1440, 1024, 390, 320].includes(width)) await capture(width)
      }
      for (const val of ['', '-1', '0', '1.2', '1e2', '10000', 'abc']) {
        await $('#amount').fill(val)
        await click('Submit order')
        assert.equal(await $('#amount').getAttribute('aria-invalid'), 'true')
        assert.equal(await $('tbody tr').count(), 1)
        await layout(p)
      }
      await $('#amount').fill('9999')
      await click('Sell')
      assert.match(await $('.status p').innerText(), /−9999/)
      await $('#amount').fill('40')
      await button('Submit order').dblclick()
      await title('Order confirmed')
      assert.equal(await $('tbody tr').count(), 3)
      await click('View order history')
      assert.equal(await $('tbody tr').count(), 1)
      assert.match(await $('tbody').innerText(), /Sell SIM-A/)
      await layout(p)
      await click('Executions')
      assert.match(await $('tbody').innerText(), /O-301/)
      await click('Position')
      assert.equal(await $('td').last().innerText(), '−40')
      await click('New order')
      await title('Ready to submit')
      assert.equal(await $('#amount').inputValue(), '40')
      assert.equal(
        await $('tbody tr').filter({ hasText: 'Submitted' }).count(),
        1,
      )
      assert.equal(await $('dl code').innerText(), 'A18')
      await click('Buy')
      await $('#amount').fill('100')
      await click('Submit order')
      await title('Order confirmed')
      await click('Position')
      assert.equal(await $('td').last().innerText(), '+60')
      await resize(1024)
      await button('New order').dblclick()
      await title('Ready to submit')
      assert.equal(await $('dl code').innerText(), 'A19')
      assert.equal(
        await $('tbody tr').filter({ hasText: 'Submitted' }).count(),
        2,
      )
      await click('Position')
      await click('Reset Account A')
      await click('Cancel')
      assert.equal(await $('td').last().innerText(), '+60')
      await click('Reset Account A')
      await click('Clear account')
      await resize(1024)
      await click('Preview timeout')
      await title('Confirmation missing')
      assert.equal(await $('#amount').count(), 0)
      await capture('timeout')
      await resize(390)
      await capture('timeout-phone')
      await click('Orders')
      assert.match(await $('.notice').innerText(), /unconfirmed/)
      await click('Check status')
      await title('Order found')
      assert.equal(
        await $('tbody tr').filter({ hasText: 'Submitted' }).count(),
        1,
      )
      await click('Orders')
      assert.equal(await $('tbody tr').count(), 1)
      await $('select').selectOption('B')
      await title('Ready to submit')
      assert.equal(await $('dl code').innerText(), 'B17')
      await click('Position')
      assert.equal(await $('td').last().innerText(), '0')
      await click('Preview timeout')
      await title('Confirmation missing')
      await click('Retry order')
      await title('Order confirmed')
      assert.equal(
        await $('tbody tr').filter({ hasText: 'Submitted' }).count(),
        2,
      )
      assert.equal(await $('tbody tr').filter({ hasText: 'B17' }).count(), 4)
      await click('Orders')
      assert.equal(await $('tbody tr').count(), 1)
      assert.match(await $('tbody').innerText(), /O-701/)
      await click('Refresh')
      await p.getByText(/^Updated /).waitFor()
      await resize(1024)
      await capture('orders')
      await click('Reset Account B')
      await click('Clear account')
      await $('select').selectOption('A')
      assert.match(await $('tbody').innerText(), /O-301/)
      await p.reload()
      await title('Ready to submit')
      assert.equal(await $('tbody tr').count(), 1)
      assert.deepEqual(errors, [])
    },
  )
}

test('Offline form, keyboard and large text', async (t) => {
  const b = await chromium.launch()
  t.after(() => b.close())
  const p = await b.newPage({ viewport: { width: 1024, height: 768 } })
  p.setDefaultTimeout(4000)
  await p.context().setOffline(true)
  await p.goto(new URL('../review/desk.html', import.meta.url).href)
  const k = (key) => p.keyboard.press(key)
  await k('Tab')
  assert.equal(await p.locator(':focus').evaluate((el) => el.tagName), 'SELECT')
  await k('Tab')
  await k('Tab')
  await k('Space')
  assert.match(await p.locator('h1').innerText(), /Sell/)
  await k('Tab')
  assert.equal(await p.locator(':focus').getAttribute('id'), 'amount')
  await k('Control+a')
  await k('1')
  await k('Enter')
  await p.getByText('Order confirmed', { exact: true }).waitFor()
  assert.match(await p.locator('.status p').innerText(), /−1/)
  await k('Tab')
  assert.equal((await p.locator(':focus').innerText()).trim(), 'New order')
  await k('Enter')
  await p.locator('#amount:focus').waitFor()
  await p.addStyleTag({ content: ':root{font-size:200%}' })
  await layout(p)
})
test('The desk serves one local document only', async () => {
  for (const path of [
    'src/desk/main.tsx',
    'review/desk.html',
    'package.json',
    'dist/index.html',
  ]) {
    assert.equal((await fetch(url + path)).status, 404)
  }
  assert.equal((await fetch(url, { method: 'POST' })).status, 404)
  assert.match(await (await fetch(url)).text(), /connect-src 'none'/)
})
