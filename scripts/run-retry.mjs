import { spawnSync, execFileSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
if (git('status', '--porcelain'))
  throw Error('Use a clean checkout for a recorded run')
const commit = git('rev-parse', 'HEAD')
const capture = process.argv[2] === 'record'
const mode = capture ? 'matrix' : process.argv[2]
if (
  !['hidden', 'corrected', 'matrix', 'defect', 'core', 'extended'].includes(
    mode,
  )
)
  throw Error('Choose hidden, defect, corrected, matrix or core')
const project = 'paata-retry-' + randomUUID().slice(0, 12)
const folder = resolve('review/retry', mode + '-' + project.slice(-12))
mkdirSync(folder, { recursive: true })
const env = {
  ...process.env,
  EXERCISE_PORT: '4194',
  RETRY_PROJECT: project,
  RETRY_RESULTS: folder,
  RETRY_MODE: mode,
  RETRY_TRACE: capture ? 'private' : 'off',
}
const compose = (...args) =>
  execFileSync(
    'docker',
    [
      '--context',
      process.env.LAB_CONTEXT || 'desktop-linux',
      'compose',
      '-f',
      'compose.exercise.yaml',
      '-p',
      project,
      ...args,
    ],
    { env, stdio: 'inherit', timeout: 120000 },
  )
const cli = resolve('node_modules/playwright/cli.js')
const spec = readFileSync('automation/tests/order-retry.spec.ts')
writeFileSync(resolve(folder, 'order-retry.spec.ts'), spec)
writeFileSync(
  resolve(folder, 'run.json'),
  JSON.stringify(
    {
      commit,
      source: process.env.GITHUB_ACTIONS === 'true' ? 'CI' : 'Local',
      started: new Date().toISOString(),
      mode,
      project,
      specSha256: createHash('sha256').update(spec).digest('hex'),
    },
    null,
    2,
  ),
)
console.log('Evidence:', folder)
let stopping = false
for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, () => {
    if (!stopping) {
      stopping = true
      compose('down', '--volumes')
    }
    process.exit(130)
  })
try {
  const { createServer } = await import('node:net')
  await new Promise((ok, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(4194, '127.0.0.1', () => server.close(ok))
  })
  compose('up', '-d', '--wait', '--wait-timeout', '90')
  if (mode === 'extended') {
    execFileSync(process.execPath, ['scripts/extended.mjs'], {
      env,
      stdio: 'inherit',
    })
  } else {
    const result = spawnSync(
      process.execPath,
      mode === 'core'
        ? ['scripts/check-core.mjs']
        : [cli, 'test', '--config=automation/playwright.config.ts'],
      { env, encoding: 'utf8', timeout: 300000 },
    )
    const output = (result.stdout || '') + (result.stderr || '')
    writeFileSync(resolve(folder, 'console.txt'), output)
    process.stdout.write(output)
    if (result.error) throw result.error
    // Keep intentional failures red. The demo never converts a failure into a pass.
    process.exitCode = result.status ?? 1
  }
} finally {
  compose('down', '--volumes')
}
