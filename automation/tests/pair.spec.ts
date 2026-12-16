import { apiPrecision } from '../api/orders.client'
import { test, expect } from 'playwright/test'
import { writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createExercise } from '../api/orders.client'
import { readLedger } from '../database/order-evidence'
const root = process.env.RETRY_RESULTS!,
  round = Number(process.env.CHECK_SUITE!.slice(-1))
const file = (n: number, key: string) =>
  join(root, 'pair-' + n + '-' + key + '.txt')
for (const account of ['A', 'B'] as const)
  test('Shared reference • ' + account, async ({ page, context }, info) => {
    const other = account === 'A' ? 'B' : 'A',
      quantity = account === 'A' ? 100 : 37
    const { conn, path, snapshot } = await createExercise(
      'corrected',
      account,
      true,
    )
    const read = () => readLedger('corrected', conn.run, account)
    expect((await read()).orders).toEqual([])
    await page.addInitScript(
      (conn) =>
        sessionStorage.setItem(
          'exercise.current',
          JSON.stringify({ conn, side: 'Buy', amount: '100', sent: false }),
        ),
      conn,
    )
    await page.goto('/')
    const publish = (key: string, value: string) =>
      writeFileSync(file(round, key), value, { flag: 'wx' })
    async function wait(key: string) {
      await expect
        .poll(() => existsSync(file(round, key)), { timeout: 22000 })
        .toBeTruthy()
      return readFileSync(file(round, key), 'utf8')
    }
    publish(account, conn.run)
    const peer = await wait(other)
    expect(peer).not.toBe(conn.run)
    const inspect = async (run: string) =>
      (
        await page.request.get(path.replace(conn.run, run) + 'inspection', {
          headers: { 'X-Demo-Session': conn.token },
        })
      ).status()
    expect(await inspect(peer)).toBe(401)
    if (round > 1) {
      const prior = readFileSync(file(round - 1, account), 'utf8')
      expect(prior).not.toBe(conn.run)
      expect(await inspect(prior)).toBe(401)
    }
    const start = Date.now()
    publish(account + '-start', String(start))
    await wait(other + '-start')
    const result = await page.evaluate(
      async ({ path, conn, quantity }) => {
        const r = await fetch(path + 'orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Demo-Session': conn.token,
          },
          body: JSON.stringify({
            quantity,
            side: 'Buy',
            reference: 'A17',
            instrument: 'SIM-A',
            kind: 'Market',
          }),
          signal: AbortSignal.timeout(3000),
        }).catch((e) => e.name)
        return typeof r === 'string' ? r : r.status
      },
      { path, conn, quantity },
    )
    expect(account === 'A' ? ['TimeoutError', 'AbortError'] : [201]).toContain(
      result,
    )
    async function verify() {
      const [api, sql] = await Promise.all([snapshot(), read()])
      expect(sql.orders).toHaveLength(1)
      expect(sql.orders[0]).toMatchObject({
        account,
        reference: 'A17',
        quantity,
        outstanding: 0,
        filled: quantity,
      })
      expect(api.orders).toEqual(apiPrecision(sql.orders))
      expect(sql.fills).toHaveLength(1)
      expect(sql.fills[0]).toMatchObject({
        quantity,
        order_id: sql.orders[0].id,
      })
      expect(sql.net).toBe(quantity)
      expect(api.position).toEqual({
        gross: String(quantity),
        net: String(quantity),
        open: '0',
      })
      return sql
    }
    const sql = await verify()
    publish(account + '-ready', String(Date.now()))
    await wait(other + '-ready')
    const overlap =
      Math.min(+(await wait('A-ready')), +(await wait('B-ready'))) -
      Math.max(start, +(await wait(other + '-start')))
    expect(overlap).toBeGreaterThan(0)
    async function finish() {
      const response = await page.request.post(path + 'finish', {
        headers: { 'X-Demo-Session': conn.token },
        data: {},
      })
      expect(response.ok()).toBe(true)
      const snapshot = await page.request.get(path + 'snapshot', {
        headers: { 'X-Demo-Session': conn.token },
      })
      expect(snapshot.status()).toBe(409)
    }
    if (account === 'A') {
      await finish()
      await context.close()
      publish('closed', 'yes')
    } else {
      await wait('closed')
      expect(await verify()).toEqual(sql)
      await finish()
    }
    await info.attach('isolation', {
      body: JSON.stringify({
        round,
        account,
        quantity,
        worker: info.workerIndex,
        overlap,
        sql,
      }),
      contentType: 'application/json',
    })
  })
