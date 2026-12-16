import { defineConfig } from 'playwright/test'
import { join } from 'node:path'
const dir = process.env.RETRY_RESULTS!,
  suite = process.env.CHECK_SUITE!
if (!dir || !['pair1', 'pair2', 'pair3', 'smoke', 'lifecycle'].includes(suite))
  throw Error('Use test:extended')
const pair = suite.startsWith('pair')
export default defineConfig({
  testDir: './tests',
  testMatch: '**/' + (pair ? 'pair' : suite) + '.spec.ts',
  workers: pair ? 2 : 1,
  fullyParallel: pair,
  timeout: 60000,
  retries: 0,
  outputDir: join(dir, suite + '-files'),
  reporter: [['list'], ['json', { outputFile: join(dir, suite + '.json') }]],
  projects: (suite === 'smoke'
    ? (['chromium', 'firefox', 'webkit'] as const)
    : (['chromium'] as const)
  ).map((browserName) => ({ name: browserName, use: { browserName } })),
  use: { baseURL: 'http://127.0.0.1:4194', actionTimeout: 9000 },
})
