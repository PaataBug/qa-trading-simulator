import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { chromium, firefox, webkit } from 'playwright'
import { serve } from '../scripts/serve.mjs'

let server, url
before(async () => {
  server = serve()
  await once(server, 'listening')
  url = 'http://127.0.0.1:' + server.address().port + '/'
  if (process.env.CAPTURE) await mkdir('review', { recursive: true })
})
after(() => server.close())

async function checkFit(page) {
  const problems = await page.evaluate(() => {
    const errors = []
    if (document.documentElement.scrollWidth > innerWidth + 1)
      errors.push('page overflow')
    const controls = Array.from(
      document.querySelectorAll('a:not(.skip),button,summary,.cert b,h1,h2,h3'),
    ).filter((n) => n.getClientRects().length > 0)
    for (const n of controls) {
      const r = n.getBoundingClientRect()
      if (r.left < -1 || r.right > innerWidth + 1) errors.push(n.textContent)
    }
    const nodes = Array.from(document.querySelectorAll('.map button'), (n) =>
      n.getBoundingClientRect(),
    )
    for (const [i, a] of nodes.entries())
      for (const b of nodes.slice(i + 1)) {
        if (
          a.left < b.right - 1 &&
          b.left < a.right - 1 &&
          a.top < b.bottom - 1 &&
          b.top < a.bottom - 1
        )
          errors.push('overlapping skills')
      }
    return errors
  })
  assert.deepEqual(problems, [])
}

for (const engine of [chromium, firefox, webkit]) {
  test(engine.name() + ' • homepage and replay', async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    const errors = []
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(4500)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (!r.url().startsWith(url)) errors.push('external request')
    })
    await page.goto(url)
    const $ = (s) => page.locator(s)
    const click = async (s) => $(s).click()
    const shot = async (name) => {
      if (engine === chromium && process.env.CAPTURE)
        await page.screenshot({
          path: 'review/' + name + '.png',
          fullPage: true,
        })
    }
    assert.match(await $('h1').innerText(), /Paata\s+Bugianishvili/)
    assert.equal(
      await $('.who a').getAttribute('href'),
      'https://www.linkedin.com/in/paata-bugianishvili/',
    )
    for (const w of [1440, 1024, 768, 390, 360, 320]) {
      await page.setViewportSize({ width: w, height: w > 768 ? 960 : 844 })
      await checkFit(page)
      if (
        engine === chromium &&
        process.env.CAPTURE &&
        (w === 1440 || w === 390)
      )
        await $('.study').screenshot({ path: 'review/case-' + w + '.png' })
      if (w !== 768 && w !== 320) await shot('home-' + w)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    for (const hash of ['#order', '#tools', '#training', '#about', '#top']) {
      await click(
        (hash === '#top' ? 'footer' : 'nav') + ' a[href="' + hash + '"]',
      )
      assert.ok(page.url().endsWith(hash))
    }
    assert.match(
      await $('#case-title').textContent(),
      /Testing for\s*duplicate orders/,
    )
    assert.match(await $('.expected').innerText(), /One order for 100 units/)
    const steps = [
      'first request',
      'delay the response',
      'compare both requests',
      'one confirmation',
    ]
    for (const [index, check] of steps.entries()) {
      if (index) await click('.next')
      assert.equal(await $('.rsteps [aria-pressed=true]').count(), 1)
      assert.ok((await $('.stage p').innerText()).includes(check))
    }
    await page.setViewportSize({ width: 320, height: 700 })
    await checkFit(page)
    await page.setViewportSize({ width: 390, height: 844 })
    const texts = ['Possibly. The first', 'Possibly. The retry', 'Exactly.']
    for (const [i, label] of texts.entries()) {
      await $('.choices button').nth(i).click()
      assert.equal(await $('.choices [aria-pressed=true]').count(), 1)
      assert.ok(
        (await $('.question [role=status]').innerText()).startsWith(label),
      )
      await checkFit(page)
      if (engine === chromium && process.env.CAPTURE)
        await $('.study').screenshot({
          path: 'review/answer-' + (i + 1) + '.png',
        })
    }
    await page.setViewportSize({ width: 1440, height: 960 })
    await checkFit(page)
    if (engine === chromium && process.env.CAPTURE)
      await $('.study').screenshot({ path: 'review/replay-desktop.png' })
    await click('.next')
    assert.equal(await $('.question').count(), 0)
    await $('.rsteps button').nth(3).click()
    assert.equal(await $('.choices [aria-pressed=true]').count(), 0)
    await click('.case-links a[href="#tools"]')
    for (const mode of [0, 1]) {
      await $('.modes button').nth(mode).click()
      assert.equal(await $('.map button').count(), 9)
      for (const n of await $('.map button').all()) {
        await n.click()
        assert.equal(
          await $('.extract h3').textContent(),
          await n.locator('span').textContent(),
        )
      }
      await checkFit(page)
    }
    await click('.case-links a[href="#release"]')
    assert.equal(await $('details.reason').count(), 4)
    for (const d of await $('details.reason').all()) {
      const p = d.locator('p')
      const was = await p.isVisible()
      await d.locator('summary').click()
      assert.equal(await p.isVisible(), !was)
    }
    await page.setViewportSize({ width: 360, height: 800 })
    assert.deepEqual(await $('.cert b').allTextContents(), [
      'Claude Code in Action',
      'Model Context Protocol: Advanced Topics',
      'Introduction to Agent Skills',
      'Claude Code 101',
      'Introduction to Model Context Protocol',
      'Introduction to Subagents',
    ])
    await click('.more')
    assert.equal(await $('.cert').count(), 9)
    assert.equal(await $('.cert').filter({ hasText: 'Anthropic' }).count(), 8)
    assert.doesNotMatch(await $('#certs').innerText(), /Bedrock|Cowork/i)
    assert.equal(await $('.cert .plate').count(), 9)
    await $('.cert').nth(1).press('Enter')
    await $('dialog[open]').waitFor()
    assert.equal(
      await $('#courseTitle').textContent(),
      'Model Context Protocol: Advanced Topics',
    )
    await page.keyboard.press('Escape')
    await $('dialog[open]').waitFor({ state: 'hidden' })
    assert.equal(await $('.appearance').count(), 1)
    assert.equal(await $('.mast .appearance').count(), 1)
    assert.equal(await $('#training .appearance').count(), 0)
    await click('.more')
    assert.equal(await $('.cert').count(), 6)
    assert.equal(await $('.aiModes button').count(), 2)
    assert.equal(await $('.aiModes select').count(), 0)
    await click('.mast [aria-label="Dark mode"]')
    assert.equal(await $('html').getAttribute('data-theme'), 'dark')
    await click('.mast [aria-label="Light mode"]')
    assert.equal(await $('html').getAttribute('data-theme'), 'light')
    await $('.aiModes button').nth(1).press('Enter')
    await $('.aiClaims button').nth(1).press('Enter')
    await $('.aiSuggested')
      .filter({ hasText: 'Acceptance is unknown' })
      .waitFor()
    assert.equal(await $('[download="Sources-B.json"]').count(), 1)
    await $('.aiModes button').first().press('Enter')
    await $('.aiClaims button').nth(4).press('Enter')
    await $('.aiSuggested')
      .filter({ hasText: 'Compare the retry ID' })
      .waitFor()
    assert.equal(await $('[download="Sources-A.json"]').count(), 1)
    await checkFit(page)
    assert.deepEqual(errors, [])
  })
}

test('Offline, keyboard, reduced motion and 200% text', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 1024, height: 768 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(3500)
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  assert.equal(
    await page
      .locator('.rsteps button')
      .first()
      .evaluate((e) => getComputedStyle(e).transitionDuration),
    '0s',
  )
  const key = (k) => page.keyboard.press(k)
  const focus = () => page.locator(':focus').first()
  await key('Tab')
  assert.match(await focus().textContent(), /Skip to case/)
  await key('Enter')
  assert.equal(await focus().getAttribute('id'), 'order')
  await key('Tab')
  assert.equal(await focus().getAttribute('href'), '#tools')
  await key('Tab')
  await key('Tab')
  assert.match(await focus().innerText(), /Next step/)
  await key('Space')
  assert.match(await page.locator('.stage p').innerText(), /delay the response/)
  await key('Tab')
  await key('Enter')
  assert.match(await page.locator('.stage p').innerText(), /first request/)
  await page.locator('.map button').nth(5).focus()
  await key('Enter')
  assert.equal(await page.locator('.extract h3').innerText(), 'SQL')
  await page.locator('.aiReport summary').focus()
  await key('Space')
  assert.equal(await page.locator('.aiReport[open] h4').count(), 6)
  await page.locator('.more').focus()
  await key('Space')
  assert.equal(await page.locator('.cert').count(), 9)
  assert.equal(await focus().getAttribute('aria-expanded'), 'true')
  await page.addStyleTag({ content: ':root {font-size:200%}' })
  await checkFit(page)
})

test('Only the built document is served', async () => {
  for (const path of ['src/Home.tsx', 'review/home-1440.png', 'package.json']) {
    assert.equal((await fetch(url + path)).status, 404)
  }
})
