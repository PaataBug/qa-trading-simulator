import { chromium, firefox, webkit, expect } from 'playwright/test'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const folder = 'review/release'
mkdirSync(folder, { recursive: true })
const data = JSON.parse(readFileSync('src/release.json'))
const copy = JSON.parse(readFileSync('src/review-copy.json'))
const file = pathToFileURL(resolve('dist/index.html')).href
for (const engine of [chromium, webkit, firefox]) {
  const b = await engine.launch()
  try {
    const page = await b.newPage({
      reducedMotion: 'reduce',
      offline: engine !== webkit,
      viewport: { width: 1366, height: 900 },
    })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('request', (r) => {
      if (r.url().split('#')[0] !== file) errors.push(r.url().slice(0, 60))
    })
    await page.route('**/*', (r) =>
      r.request().url().split('#')[0] === file ? r.continue() : r.abort(),
    )
    const $ = (s) => page.locator(s)
    const fit = async (label) => {
      const bad = await page.evaluate(() =>
        [...document.querySelectorAll('.lead,.lead *')]
          .filter(
            (n) =>
              n.clientWidth > 0 &&
              n.scrollWidth > n.clientWidth + 2 &&
              n.getClientRects().length > 0,
          )
          .map((n) => [n.tagName, n.className, n.scrollWidth, n.clientWidth]),
      )
      assert.deepEqual(bad, [], label + ' ' + JSON.stringify(bad))
    }
    const nav = async (n) => {
      const a = $('.leadNav button').nth(n)
      await a.press('Enter')
      await expect(a).toHaveAttribute('aria-pressed', 'true')
    }
    const visit = async (key) => {
      await page.goto(file + key)
      await page.addStyleTag({
        content: 'html{scroll-behavior:auto!important}',
      })
    }
    await visit('#release')
    await expect($('.leadIntro')).toContainText(data.memo)
    const download = page.waitForEvent('download')
    await $('.lead [download]').click()
    const dl = await download
    assert.equal(dl.suggestedFilename(), 'Release-decision.pdf')
    const dest = folder + '/' + engine.name() + '.pdf'
    for (let i = 0; ; i++) {
      try {
        await dl.saveAs(dest)
        break
      } catch (e) {
        if (i > 12 || !String(e).includes('EBUSY')) throw e
        await page.waitForTimeout(150)
      }
    }
    assert.deepEqual(
      readFileSync(dest),
      readFileSync('docs/Release-decision.pdf'),
    )
    for (const width of [1366, 390, 320, 820]) {
      await page.setViewportSize({ width, height: 844 })
      await nav(0)
      for (const [i, r] of copy.risks.entries()) {
        await $('.riskList button').nth(i).press('Enter')
        await expect($('.leadFocus')).toContainText(r[2])
        await expect($('.leadFocus')).toBeFocused()
        await fit('risk ' + width + ' ' + i)
      }
      await nav(1)
      for (const [i, r] of data.rows.entries()) {
        await $('.riskList button').nth(i).press('Enter')
        await expect($('.leadFocus')).toContainText(r.retry.toFixed(1) + ' ms')
        for (const fact of [
          r.run,
          r.observed.toFixed(1),
          r.abort.toFixed(1),
          data.commit,
          'HTTP ' + r.http,
          r.open + ' open',
          r.fill,
        ])
          await expect($('.leadFocus')).toContainText(fact)
        await expect($('.leadFocus')).toBeFocused()
        await fit('timeline ' + width + ' ' + i)
      }
      await nav(2)
      await expect($('.leadFocus')).toContainText(data.defer)
      await $('.timebox button').last().press('Space')
      await expect($('.leadFocus')).toContainText('30 minutes')
      for (const [i, entry] of copy.charters.entries()) {
        await $('.leadFocus summary').nth(i).press('Enter')
        await expect($('.leadFocus details').nth(i)).toContainText(entry[2])
      }
      await fit('strategy ' + width)
      await nav(3)
      await expect($('.leadFocus')).toContainText('rollback cannot undo')
      await fit('response ' + width)
    }
    await $('.hfilters select').nth(2).selectOption('webkit')
    await nav(0)
    await $('.riskList button').nth(2).click()
    await expect($('.leadFocus')).toContainText('40-unit fill')
    await $('.leadFocus button').click()
    await expect($('#check-focus')).toContainText('Partial fill')
    await expect($('.hfilters select').nth(2)).toHaveValue('webkit')
    await $('.return-review').click()
    await expect($('.leadFocus')).toBeFocused()
    await expect($('.leadFocus')).toContainText('40-unit fill')
    await nav(1)
    await $('.leadFocus button').first().click()
    await expect($('.leadFocus')).toContainText('361558a2')
    await $('.leadFocus button').last().click()
    await expect($('#check-focus')).toContainText('Timing evidence missing')
    await page.goBack()
    await expect($('.leadFocus')).toBeFocused()
    await expect($('.leadFocus')).toContainText('361558a2')
    await visit('#release/risk-3')
    await page.reload()
    await expect($('.leadFocus')).toContainText('restart')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addStyleTag({
      content: 'body{zoom:2}html{scroll-behavior:auto!important}',
    })
    for (const n of [0, 1, 2, 3]) {
      await nav(n)
      await fit('zoom ' + n)
    }
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      'PASS · 4 widths, keyboard, download bytes, filters, back, direct entry, 200% CSS zoom, no extra requests',
    )
  } finally {
    await b.close()
  }
}
