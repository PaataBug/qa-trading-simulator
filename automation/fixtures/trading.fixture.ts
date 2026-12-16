import { test as base } from 'playwright/test'
import { createExercise } from '../api/orders.client'
import { readLedger } from '../database/order-evidence'
import { tradingDesk } from '../pages/trading-desk'
import { timing, orderFacts } from '../assertions/order-integrity'

async function exercise(
  page: import('playwright/test').Page,
  mode: 'hidden' | 'corrected' | 'defect',
) {
  const { conn, path, snapshot } = await createExercise(mode)
  const read = () => readLedger(mode, conn.run)
  const start = await read()
  const desk = await tradingDesk(page, conn, path, read)
  async function collect() {
    const screen = await desk.capture()
    const [api, after] = await Promise.all([snapshot(), read()])
    return {
      start,
      ...screen,
      api,
      after,
      timing: timing(screen.browser),
      ...orderFacts(after),
    }
  }
  return { start, desk, collect }
}
export type Evidence = Awaited<
  ReturnType<Awaited<ReturnType<typeof exercise>>['collect']>
>
export const test = base.extend<{ lab: Awaited<ReturnType<typeof exercise>> }>({
  lab: async ({ page }, use, info) => {
    const mode = info.project.name
    if (mode !== 'hidden' && mode !== 'corrected' && mode !== 'defect')
      throw Error('Unexpected target')
    const lab = await exercise(page, mode)
    await use(lab)
  },
})
