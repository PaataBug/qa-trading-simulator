import { chromium, webkit, firefox, expect } from 'playwright/test'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const file = pathToFileURL(resolve('dist/index.html')).href
const server = createServer((req, res) => {
  const f = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/investigation/': 'investigation/index.html',
  }[req.url]
  if (!f) {
    res.writeHead(404).end()
    return
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(readFileSync('review/featured/site/' + f))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const host = 'http://127.0.0.1:' + server.address().port
try {
  for (const engine of [chromium, webkit, firefox]) {
    const b = await engine.launch()
    try {
      const p = await b.newPage({
        viewport: { width: 1366, height: 910 },
        colorScheme: 'dark',
        reducedMotion: 'reduce',
      })
      p.setDefaultTimeout(12000)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message.slice(0, 100)))
      await p.route('**/*', (r) => {
        if (
          r
            .request()
            .url()
            .startsWith(host + '/') ||
          r.request().url().startsWith(file)
        )
          return r.continue()
        errors.push('Unexpected external request')
        return r.abort()
      })
      const $ = (s) => p.locator(s)
      const theme = (t) => expect($('html')).toHaveAttribute('data-theme', t)
      const fit = async (note) => {
        const bad = await p.evaluate(() => {
          const problems = []
          if (document.documentElement.scrollWidth > innerWidth + 2)
            problems.push('page')
          for (const n of document.querySelectorAll(
            '.cert,.certText,.appearance,#training h2,dialog,.issuer,.mast,nav,.entry header',
          )) {
            if (n.clientWidth && n.scrollWidth > n.clientWidth + 3)
              problems.push([
                n.tagName,
                n.className,
                n.clientWidth,
                n.scrollWidth,
              ])
          }
          return problems
        })
        assert.deepEqual(
          bad,
          [],
          engine.name() + ' ' + note + JSON.stringify(bad),
        )
      }
      await p.goto(file + '#training')
      await theme('dark')
      await expect($('.appearance')).toHaveCount(1)
      await expect($('.mast .appearance')).toHaveCount(1)
      await expect($('.cert')).toHaveCount(6)
      await $('.more').press('Enter')
      await expect($('.cert')).toHaveCount(9)
      assert.equal(
        await $('#certs .issuer').filter({ hasText: 'TestRail' }).count(),
        1,
      )
      assert.doesNotMatch(await $('#certs').textContent(), /Bedrock|Cowork/)
      for (const w of [1366, 820, 390, 320]) {
        await p.setViewportSize({ width: w, height: 844 })
        for (const mode of ['Light', 'Dark']) {
          await $('.mast [aria-label="' + mode + ' mode"]').press('Enter')
          await theme(mode.toLowerCase())
          await expect($('.mast [aria-pressed=true]')).toHaveAttribute(
            'aria-label',
            mode + ' mode',
          )
          await fit(w + ' ' + mode)
        }
      }
      for (let n = 0; n < 9; n++) {
        const c = $('.cert').nth(n)
        await c.press('Enter')
        await expect($('dialog')).toBeVisible()
        await expect($('#courseTitle')).toHaveText(
          await c.locator('b').textContent(),
        )
        await expect($('dialog .issuer')).toHaveText(
          await c.locator('.issuer').textContent(),
        )
        await fit('detail ' + n)
        if (n % 2) await $('.dismiss').click()
        else await p.keyboard.press('Escape')
        await expect(c).toBeFocused()
      }
      await $('.cert').nth(4).click()
      await $('dialog a[href="#ai/B/1"]').click()
      await expect($('.aiCheck')).toContainText('Was the order accepted?')
      await $('.mast [aria-label="Light mode"]').click()
      await expect($('.aiCheck')).toContainText('Was the order accepted?')
      await theme('light')
      await p.reload()
      const retained = await $('html').getAttribute('data-theme')
      await p.goto(host + '/')
      await theme('dark')
      await $('.mast [aria-label="Light mode"]').click()
      await p.reload()
      await theme('light')
      await p.goto(host + '/investigation/')
      await theme('light')
      await $('[aria-label="Dark mode"]').press('Enter')
      await theme('dark')
      await p.emulateMedia({ colorScheme: 'light' })
      await theme('dark')
      await $('[aria-label="Use device theme"]').click()
      await theme('light')
      await p.emulateMedia({ colorScheme: 'dark' })
      await theme('dark')
      await $('.entry header a').click()
      await theme('dark')
      await p.setViewportSize({ width: 390, height: 844 })
      await p.addStyleTag({ content: 'body{zoom:2}' })
      await fit('zoom')
      await $('.cert').first().press('Enter')
      await expect($('dialog')).toBeVisible()
      await fit('zoom dialog')
      await p.keyboard.press('Escape')
      await p.addInitScript(() =>
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw Error('Storage blocked')
          },
        }),
      )
      await p.reload()
      await $('.mast [aria-label="Light mode"]').click()
      await theme('light')
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        'both themes, 4 widths, zoom, 9 dialogs, keyboard, focus, evidence link, saved preference across local pages, OS changes, blocked storage OK. File reload theme:',
        retained,
      )
    } finally {
      await b.close()
    }
  }
} finally {
  server.close()
}
