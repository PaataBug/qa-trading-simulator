import { expect } from 'playwright/test'
import { test } from '../fixtures/trading.fixture'
import { verifyRetry } from '../assertions/order-integrity'

test('Retrying A17 after a lost confirmation must leave exactly one order', async ({
  lab,
}, info) => {
  const { start, desk } = lab
  expect(start).toMatchObject({
    orders: [],
    fills: [],
    requests: [],
    net: 0,
    held: null,
  })
  await desk.submitOnce()
  await desk.retryOnce()

  const evidence = await lab.collect()
  await info.attach('retry-evidence', {
    body: JSON.stringify(evidence, null, 2),
    contentType: 'application/json',
  })
  verifyRetry(evidence)

  const { ids, after, api, filled, open } = evidence
  expect(ids.length, 'A17 must resolve to one distinct accepted order').toBe(1)
  expect(after.requests[1]).toMatchObject({
    outcome: 'Replayed',
    order_id: ids[0],
  })
  expect(evidence.browser.calls[1].status).toBe(200)
  expect(after.fills).toMatchObject([{ order_id: ids[0], quantity: 100 }])
  expect({ filled, open, net: after.net }).toEqual({
    filled: 100,
    open: 0,
    net: 100,
  })
  expect(after.orders[0]).toMatchObject({ filled: 100, outstanding: 0 })
  expect(api.position).toEqual({ gross: '100', open: '0', net: '100' })
})
