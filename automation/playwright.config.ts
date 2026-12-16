import { defineConfig } from 'playwright/test'
import { join } from 'node:path'
const folder = process.env.RETRY_RESULTS
const mode = process.env.RETRY_MODE
if (
  !folder ||
  !['hidden', 'corrected', 'defect', 'matrix'].includes(mode ?? '')
)
  throw Error('Run npm run demo:retry or npm run test:retry')
export default defineConfig({
  testDir: './tests',
  testMatch: '**/order-retry.spec.ts',
  outputDir: join(folder, 'artifacts'),
  workers: 1,
  retries: 0,
  repeatEach: 2,
  timeout: 35000,
  reporter: [['list'], ['json', { outputFile: join(folder, 'result.json') }]],
  projects:
    mode === 'matrix'
      ? ['defect', 'hidden', 'corrected'].map((name) => ({ name }))
      : [{ name: mode }],
  use: {
    browserName: 'chromium',
    baseURL: 'http://127.0.0.1:4194',
    trace: process.env.RETRY_TRACE === 'private' ? 'on' : 'off',
    actionTimeout: 8000,
  },
})
