import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
for (const suite of ['pair1', 'pair2', 'pair3', 'lifecycle', 'smoke']) {
  const result = spawnSync(
    process.execPath,
    [
      resolve('node_modules/playwright/cli.js'),
      'test',
      '--config=automation/extended.config.ts',
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, CHECK_SUITE: suite },
      timeout: 240000,
    },
  )
  if (result.status !== 0) process.exitCode = 1
}
