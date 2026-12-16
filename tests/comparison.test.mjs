import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
async function moduleFor(name) {
  const { outputFiles } = await build({
    entryPoints: ['src/exercise/' + name + '.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  })
  return import(
    'data:text/javascript;base64,' +
      Buffer.from(outputFiles[0].contents).toString('base64')
  )
}
const { compare, matches } = await moduleFor('compare')
const { archive, previousRuns } = await moduleFor('archive')
const retry = {
  attempts: [
    {
      ticket: {
        reference: 'A17',
        side: 'Buy',
        quantity: 100,
        instrument: 'SIM-A',
        kind: 'Market',
      },
    },
    { retry: true },
  ],
  lookups: [],
}
const lookup = {
  attempts: retry.attempts.slice(0, 1),
  lookups: [{ ids: [301] }],
}
test('the same terms with different recovery paths are separate tests', () => {
  assert(!matches(retry, lookup))
  assert(matches(retry, structuredClone(retry)))
  const adjusted = structuredClone(retry)
  adjusted.attempts[0].ticket.quantity = 101
  assert(!matches(retry, adjusted))
})
test('an unverified read prevents a like-for-like conclusion', () => {
  const left = {
    keys: ['A17'],
    action: 'Retry order',
    verifiedTerms: true,
    report: { verified: true, gaps: [] },
  }
  assert.equal(
    compare(left, { ...left, report: { verified: false, gaps: ['Timing'] } })
      .title,
    'Comparison incomplete.',
  )
  assert.equal(
    compare(left, { ...left, action: 'Status lookup' }).title,
    'Different tests.',
  )
})
test('the tab list keeps eight completed runs and snapshots the browser observations', () => {
  const data = new Map()
  globalThis.sessionStorage = {
    getItem: (key) => data.get(key),
    setItem: (key, v) => data.set(key, v),
  }
  try {
    for (let n = 1; n <= 10; n++) {
      const run = 'run' + n
      data.set('exercise.observations', JSON.stringify({ ...retry, run }))
      archive({ run, scenario: 'hidden', reference: 'A17' })
    }
    archive({ run: 'run10', scenario: 'hidden', reference: 'A17' })
    archive({ run: 'empty', scenario: 'hidden', reference: 'A17' })
    const rows = previousRuns()
    assert.deepEqual(
      rows.map((r) => r.conn.run),
      ['run10', 'run9', 'run8', 'run7', 'run6', 'run5', 'run4', 'run3'],
    )
    assert(rows.every((r) => r.log.run === r.conn.run))
  } finally {
    delete globalThis.sessionStorage
  }
})
