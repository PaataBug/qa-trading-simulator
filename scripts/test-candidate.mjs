import { chromium, firefox, webkit } from 'playwright'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { hostname } from 'node:os'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { serve } from './serve.mjs'
const root = 'review/candidate/'
const read = (p) => readFileSync(p, 'utf8')
const html = read(root + 'site/index.html')
const data = JSON.parse(read('src/recordings.json'))
async function saved(d) {
  const name = root + d.suggestedFilename()
  for (let i = 0; ; i++) {
    try {
      await d.saveAs(name)
      return read(name)
    } catch (e) {
      if (i === 15 || !String(e).includes('EBUSY')) throw e
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}
const sha = (v) => createHash('sha256').update(v).digest('hex')
assert.deepEqual(readdirSync(root + 'site'), ['index.html'])
assert.equal(sha(html), sha(read('dist/index.html')))
assert.equal(
  data.sha256,
  sha(readFileSync('automation/tests/order-retry.spec.ts')),
)
assert.equal(
  data.assertion,
  read('automation/tests/order-retry.spec.ts')
    .split('\n')
    [data.line - 1].trim(),
)
assert(!html.includes(hostname()))
const excluded = process.env.QA_EXCLUDED_TERM?.trim()
if (excluded) assert(!html.toLowerCase().includes(excluded.toLowerCase()))
assert(
  !/127\.0\.0\.1|localhost|file:\/\/|[cC]:[\\/]+Users|trace\.zip|Bearer |Set-Cookie|Authorization:|sourceMappingURL|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i.test(
    html,
  ),
)
assert.match(html, /connect-src 'none'/)
assert.match(html, /noindex,nofollow/)
console.log('Single static file', Buffer.byteLength(html), 'bytes', sha(html))
const server = serve()
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + '/'
const file = new URL('../review/candidate/site/index.html', import.meta.url)
  .href
const runs = ['hidden', 'defect', 'corrected'].map((m) =>
  data.runs.find((r) => r.mode === m),
)
try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        reducedMotion: 'reduce',
        acceptDownloads: true,
        serviceWorkers: 'block',
      })
      const $ = (s) => page.locator(s)
      page.setDefaultTimeout(7000)
      const errors = [],
        requests = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (e) => {
        if (e.type() === 'error') errors.push(e.text().slice(0, 92))
      })
      page.on('request', (r) => {
        if (
          r.resourceType() !== 'document' ||
          ![file, base].includes(r.url().split('#')[0])
        )
          requests.push(r.resourceType())
      })
      await page.route('**/*', (route) =>
        route.request().url().split('#')[0] === base ||
        route.request().url().split('#')[0] === file
          ? route.continue()
          : route.abort(),
      )
      const active = async (id) =>
        $('.chapters [aria-current][href="#' + id + '"]').waitFor()
      const go = async (id) => {
        await $('.chapters [href="#' + id + '"]').click()
        await active(id)
      }
      const fit = async () =>
        assert(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth + 1 &&
              [
                ...document.querySelectorAll(
                  '.folio button,.folio a,.folio td,.folio th,.folio pre',
                ),
              ].every((e) => e.scrollWidth <= e.clientWidth + 2),
          ),
          engine.name() + ' overflow ' + page.url().split('#')[1],
        )
      const shot = async (s, w) => {
        if (engine === chromium) {
          await page.mouse.move(0, 0)
          const box = await $(s).boundingBox()
          const y = box.y + (await page.evaluate(() => scrollY))
          await page.screenshot({
            path: root + s.slice(1) + '-' + w + '.png',
            fullPage: true,
            clip: {
              x: 0,
              y,
              width: page.viewportSize().width,
              height: box.height,
            },
          })
        }
      }
      await page.goto(base + '#test')
      await active('test')
      await page.context().setOffline(true)
      assert.equal(await page.evaluate(() => navigator.onLine), false)
      await go('follow')
      await page.goBack()
      await active('test')
      await page.goForward()
      await active('follow')
      await $('.trail button').nth(2).focus()
      await page.keyboard.press('Space')
      assert.match(await $('.detail').innerText(), /TimeoutError/)
      for (const width of [320, 390, 768, 1366]) {
        await page.setViewportSize({ width, height: 900 })
        await go('follow')
        for (const [i, r] of runs.entries()) {
          await $('.switcher button').nth(i).click()
          for (const [j, term] of [
            'SIM-A',
            'O-301',
            'TimeoutError',
            'HTTP ' + r.calls[1].http,
            '+' + r.net,
          ].entries()) {
            await $('.trail button').nth(j).click()
            assert((await $('.detail').innerText()).includes(term))
          }
          const trail = await $('.trail').innerText()
          for (const t of [r.observedMs, r.timeoutMs, r.calls[1].startMs])
            assert(trail.includes(String(t)))
          await fit()
        }
        await $('.switcher button').first().click()
        await $('.trail button').nth(1).click()
        if ([390, 1366].includes(width)) await shot('.folio', width + '-follow')
        await go('test')
        for (const [i, r] of runs.entries()) {
          await $('.switcher button').nth(i).click()
          assert.equal(await $('code').first().textContent(), data.assertion)
          const proof = await $('.evidencePair').innerText()
          for (const item of [
            r.id,
            r.result === 'passed' ? 'Passed' : 'Failed',
            'received ' + r.orders.length,
            data.sha256,
            ...r.orders.map((o) => o.id),
            ...r.fills.map((f) => f.id),
          ])
            assert(proof.includes(item), item)
          await fit()
          if (i === 0 && [390, 1366].includes(width))
            await shot('.folio', width + '-test')
        }
        await go('compare')
        for (const i of [1, 0]) {
          await $('.switcher button').nth(i).click()
          for (const [j, r] of [runs[i], runs[2]].entries()) {
            const col = await $(
              '.ledger tbody td:nth-child(' + (j + 2) + ')',
            ).allTextContents()
            assert.deepEqual(col, [
              r.calls[0].order,
              r.calls[1].outcome + ' ' + r.calls[1].order,
              r.fills.map((f) => f.id).join(' · '),
              '+' + r.net,
              r.open + ' units',
            ])
          }
          await fit()
        }
        if ([390, 1366].includes(width)) {
          await shot('.folio', width + '-compare')
          await shot('.decision', width)
          if (engine === chromium)
            await page.screenshot({
              path: root + 'full-' + width + '.png',
              fullPage: true,
            })
        }
      }
      const download = page.waitForEvent('download')
      await $('[download="A17.json"]').click()
      const d = await download
      assert.equal(d.suggestedFilename(), 'A17.json')
      assert.deepEqual(JSON.parse(await saved(d)), data)
      const trace = page.waitForEvent('download')
      await $('[download="Trace-walkthrough.md"]').click()
      const notes = await trace
      assert.equal(notes.suggestedFilename(), 'Trace-walkthrough.md')
      assert.equal(
        await saved(notes),
        JSON.parse(read('src/walkthrough.json')).text,
      )
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.links]
            .filter((a) => a.hash && !document.getElementById(a.hash.slice(1)))
            .map((a) => a.hash),
        ),
        [],
      )
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.links]
            .filter((a) => a.protocol === 'https:')
            .map((a) => a.href),
        ),
        [
          'https://verify.skilljar.com/c/89ajkb2afpsz',
          'https://www.linkedin.com/in/paata-bugianishvili/',
        ],
      )
      await page.addStyleTag({ content: 'body{zoom:2}' })
      for (const id of ['follow', 'compare', 'test']) {
        await go(id)
        await fit()
      }
      await page.context().setOffline(false)
      await page.goto(file + '#follow')
      await active('follow')
      await go('compare')
      await go('test')
      await fit()
      assert.deepEqual(requests, [])
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        browser.version(),
        'PASS · offline interaction, 4 widths, 200% CSS zoom, history, keyboard, links, download, file · zero extra requests',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}
