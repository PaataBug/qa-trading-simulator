import { chromium, firefox, webkit, expect } from 'playwright/test'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = 'review/history'
mkdirSync(root, { recursive: true })
const report = JSON.parse(readFileSync('src/history.json'))
const url = pathToFileURL(resolve('dist/index.html')).href
for (const engine of [webkit, chromium, firefox]) {
  const b = await engine.launch()
  try {
    for (const width of [1366, 390]) {
      const size = { width, height: width === 390 ? 844 : 840 }
      const film = engine === chromium
      const page = await b.newPage({
        viewport: size,
        offline: engine !== webkit,
        reducedMotion: 'reduce',
        ...(film ? { recordVideo: { dir: root + '/raw', size } } : {}),
      })
      await page.route('**/*', (r) =>
        r.request().url().split('#')[0] === url ? r.continue() : r.abort(),
      )
      page.setDefaultTimeout(9000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (r) => {
        if (r.url().split('#')[0] !== url) errors.push(r.url().slice(0, 50))
      })
      const $ = (s) => page.locator(s)
      const pause = async () => {
        if (film) await page.waitForTimeout(950)
      }
      await page.goto(url + '#history')
      await page.addStyleTag({
        content: 'html{scroll-behavior:auto!important}',
      })
      const jump = async (s) =>
        $(s).evaluate((n) => n.scrollIntoView({ block: 'start' }))
      await jump('#history')
      await expect($('#history')).toContainText('27 of 27')
      await expect($('.hrow')).toHaveCount(6)
      await pause()
      if (film)
        await page.screenshot({ path: root + '/history-' + width + '.png' })
      const filter = $('.hfilters select')
      await filter.nth(1).selectOption('Defect demo')
      await expect($('.hrow')).toHaveCount(4)
      await $('.hrow').first().press('Enter')
      await expect($('#check-focus')).toBeFocused()
      await expect($('.hdetail')).toContainText('O-301 · O-302')
      await expect($('.hdetail')).toContainText('436.4 ms')
      await pause()
      if (film)
        await page.screenshot({ path: root + '/failure-' + width + '.png' })
      const link = page.url()
      await $('.hdetail button').click()
      await expect($('.hdetail')).toContainText('One order after retry')
      await pause()
      await page.goBack()
      await expect($('.hdetail')).toContainText('One retry, two orders')
      await expect(filter.nth(1)).toHaveValue('Defect demo')
      await $('.hdetail summary').last().click()
      await expect($('.hdetail')).toContainText('Trace unavailable')
      await pause()
      await filter.nth(3).selectOption('Inconclusive')
      await expect($('.hdetail')).toContainText('Timing evidence missing')
      await filter.nth(3).selectOption('Skipped')
      await expect($('.hgrid')).toContainText('No checks match')
      await $('.hfilters button').click()
      await filter.nth(2).selectOption('webkit')
      await expect($('.hrow')).toHaveCount(5)
      await jump('#history')
      await pause()
      const download = page.waitForEvent('download')
      await $('.history [download]').click()
      const file = await download
      const target = root + '/' + engine.name() + width + '.json'
      for (let i = 0; ; i++) {
        try {
          await file.saveAs(target)
          break
        } catch (err) {
          if (!String(err).includes('EBUSY') || i >= 12) throw err
          await page.waitForTimeout(150)
        }
      }
      assert.deepEqual(JSON.parse(readFileSync(target)), report)
      await page.goto(url + '#order')
      await page.goto(link)
      await page.reload()
      await expect($('.hdetail')).toContainText('O-301 · O-302')
      await expect(filter.nth(1)).toHaveValue('Defect demo')
      for (const w of [width, 320, 820]) {
        await page.setViewportSize({ width: w, height: size.height })
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          'overflow ' + w,
        )
      }
      await page.setViewportSize(size)
      await page.addStyleTag({ content: 'body{zoom:2}' })
      assert(
        await page.evaluate(() => {
          const n = document.querySelector('.history')
          return n.scrollWidth <= n.clientWidth + 1
        }),
        'history at zoom',
      )
      assert.deepEqual(errors, [])
      const video = page.video()
      await page.close()
      if (film) await video.saveAs(root + '/walk-' + width + '.webm')
      console.log(engine.name(), width, 'PASS')
    }
  } finally {
    await b.close()
  }
}
