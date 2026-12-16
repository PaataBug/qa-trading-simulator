import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { session, ticket, reproduce } from './api'
import { explore } from './explore'

const folder = process.env.RETRY_RESULTS!
function record(name: string, data: unknown) {
  const safe = JSON.stringify(data, null, 2)
  assert(!/session_id|"token"|x-demo-session/i.test(safe))
  writeFileSync(join(folder, name + '.json'), safe)
  console.log(name, 'verified')
}

// No browser is launched until all direct API and fixture checks finish.
const ordinary = await session()
const regular = await ordinary.submit(await ordinary.draft())
assert.equal(regular.status, 201)
const original = await ordinary.verify(1, 1, 100)
record('01-normal', { regular, original })

for (const mode of ['defect', 'hidden'] as const) {
  const result = await reproduce(mode)
  record('direct-' + mode, result.record)
}
const { s: corrected, record: retry } = await reproduce('corrected')
record('02-retry', retry)
const race = await session()
const shared = await race.draft()
const replies = await Promise.all([race.submit(shared), race.submit(shared)])
assert.deepEqual(replies.map((r) => r.status).sort(), [200, 201])
const settled = await race.verify(1, 1, 100)
assert.equal(settled.requests.length, 2)
assert.equal(new Set(settled.requests.map((q) => q.id)).size, 2)
const lookups = await Promise.all(
  replies.map(async (r) => {
    const id = r.data.order!.id
    assert.equal(id, settled.orders[0].id)
    const result = await race.request('orders?reference=' + shared.reference)
    assert.deepEqual(
      result.data.orders?.map((o) => o.id),
      [id],
    )
    return id
  }),
)
record('03-concurrent', { replies, lookups, settled })

const changes = []
for (const edit of [{ quantity: 101 }, { side: 'Sell' }]) {
  const response = await ordinary.submit({ ...ticket('A18'), ...edit })
  assert.equal(response.status, 409)
  const sql = await ordinary.verify(1, 1, 100)
  assert.equal(sql.requests.at(-1)?.outcome, 'Conflict')
  assert.deepEqual(sql.orders, original.orders)
  assert.deepEqual(sql.fills, original.fills)
  changes.push({ edit, response, sql })
}
record('04-conflicts', { before: original, changes })

const second = await corrected.submit(await corrected.draft())
assert.equal(second.status, 201)
const both = await corrected.verify(2, 2, 200)
assert.deepEqual(
  both.orders.map((o) => o.reference),
  ['A17', 'A18'],
)
assert.deepEqual(both.orders[0], retry.after.orders[0])
record('05-references', { second, both })

const staged = await session()
await staged.draft()
const script = await build({
  entryPoints: ['automation/controls/stage.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['pg-native'],
  write: false,
})
function step(action: string, id?: number) {
  execFileSync(
    'docker',
    [
      '--context',
      process.env.LAB_CONTEXT || 'desktop-linux',
      'compose',
      '-f',
      'compose.exercise.yaml',
      '-p',
      process.env.RETRY_PROJECT!,
      'exec',
      '-T',
      'desk',
      'node',
      '-',
      staged.run,
      action,
      String(id ?? 0),
    ],
    {
      input: script.outputFiles[0].contents,
      timeout: 20000,
      windowsHide: true,
    },
  )
}
step('pending')
const pending = await staged.verify(1, 0, 0, 100)
const parent = pending.orders[0].id
assert.equal(pending.orders[0].state, 'Accepted')
record('07-pending', pending)
step('40', parent)
const partial = await staged.verify(1, 1, 40, 60)
step('60', parent)
const full = await staged.verify(1, 2, 100)
assert.deepEqual(
  full.fills.map((f) => [f.order_id, f.quantity]),
  [
    [parent, 40],
    [parent, 60],
  ],
)
record('06-split', { pending, partial, full })

const b = await session('corrected', 'B')
const sell = await b.submit({ ...ticket('B17'), side: 'Sell', quantity: 35 })
assert.equal(sell.status, 201)
const bBefore = await b.verify(1, 1, -35)
const denied = []
for (const [visitor, owner] of [
  [ordinary, b],
  [b, ordinary],
]) {
  for (const route of [
    'snapshot',
    'inspection',
    'orders?reference=A18',
    'orders',
  ]) {
    const result = await visitor.request(
      route,
      route === 'orders' ? ticket('A18') : undefined,
      undefined,
      owner.run,
    )
    assert.equal(result.status, 401)
    assert.deepEqual(Object.keys(result.data), ['error'])
    denied.push({
      from: visitor.run,
      to: owner.run,
      route,
      status: result.status,
    })
  }
}
const ownA = await ordinary.verify(1, 1, 100),
  ownB = await b.verify(1, 1, -35)
assert.deepEqual(ownB, bBefore)
assert.deepEqual(ownA, changes[1].sql)
assert.deepEqual((await b.request('orders?reference=A18')).data.orders, [])
assert.deepEqual(
  (await ordinary.request('orders?reference=B17')).data.orders,
  [],
)
record('08-isolation', { ownA, ownB, denied })
console.log('8 corrected controls passed')
await explore(record)
