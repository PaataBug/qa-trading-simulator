import { expect, type Page } from 'playwright/test'
import type { Connection, Ticket } from '../api/orders.client'
import type { Ledger } from '../database/order-evidence'

type Attempt = {
  id: string
  ticket: Ticket
  start: number
  abort?: number
  reason?: string
  status?: number
  error?: string
}
export type Observation = {
  calls: Attempt[]
  before?: Ledger
  observed?: number
  readError?: boolean
}
type Probe = Window & {
  readCommitted: () => Promise<Ledger>
  observations: Observation
}

export async function tradingDesk(
  page: Page,
  conn: Connection,
  path: string,
  read: () => Promise<Ledger>,
  ready = true,
) {
  // Initialise only the empty account. Both submissions use the real desk.
  await page.addInitScript((c) => {
    if (
      location.origin === 'http://127.0.0.1:4194' &&
      !sessionStorage.getItem('exercise.current')
    )
      sessionStorage.setItem(
        'exercise.current',
        JSON.stringify({ conn: c, side: 'Buy', amount: '100', sent: false }),
      )
  }, conn)
  await page.goto('/')
  if (ready)
    await expect(
      page.getByRole('heading', { name: 'Ready to submit' }),
    ).toBeVisible()
  await expect(page.locator('.run code')).toHaveAttribute('title', conn.run)
  await page.exposeFunction('readCommitted', read)
  await page.evaluate((endpoint) => {
    const w = window as unknown as Probe
    const original = window.fetch.bind(window)
    const log: Observation = { calls: [] }
    w.observations = log
    window.fetch = async (input, init) => {
      if (input !== endpoint || init?.method !== 'POST')
        return original(input, init)
      const signal = init.signal!
      const call: Attempt = {
        id: new Headers(init.headers).get('X-Attempt-Id') ?? '',
        ticket: JSON.parse(String(init.body)),
        start: performance.now(),
      }
      log.calls.push(call)
      signal.addEventListener(
        'abort',
        () => {
          call.abort = performance.now()
          call.reason = signal.reason?.name
        },
        { once: true },
      )
      const pending = original(input, init)
      if (log.calls.length === 1) {
        // The browser timestamps delivery, not the database commit itself.
        const observe = async () => {
          while (!signal.aborted) {
            const d = await w.readCommitted()
            const received = performance.now()
            if (signal.aborted) return
            const q = d.requests.find(
              (x) => x.id === d.held && x.attempt === call.id,
            )
            if (
              d.holdStarted &&
              q &&
              d.orders.some((o) => o.id === q.order_id)
            ) {
              log.before = d
              log.observed = received
              return
            }
          }
        }
        void observe().catch(() => {
          log.readError = true
        })
      }
      try {
        const response = await pending
        call.status = response.status
        return response
      } catch (e) {
        call.error = (e as Error).name
        throw e
      }
    }
  }, path + 'orders')
  const receipts = page
    .locator('.status .eyebrow:visible')
    .filter({ hasText: /R-\d+/ })
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  return {
    async submitOnce() {
      await click('Submit order')
      await expect(
        page.getByRole('heading', { name: 'Confirmation missing' }),
      ).toBeVisible({ timeout: 7000 })
      await expect(receipts).toHaveCount(0)
    },
    async retryOnce() {
      await click('Retry order')
      await expect(receipts.first()).toBeVisible()
      await expect(
        page.getByRole('button', { name: 'Inspect QA evidence' }),
      ).toBeVisible()
    },
    async capture() {
      const browser = await page.evaluate(
        () => (window as unknown as Probe).observations,
      )
      return {
        browser,
        receipts: await receipts.allInnerTexts(),
        message: await page.locator('.status p').innerText(),
      }
    },
  }
}
