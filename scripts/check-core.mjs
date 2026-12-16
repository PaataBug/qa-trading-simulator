import { build } from 'esbuild'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
if (
  process.env.RETRY_MODE !== 'core' ||
  !/^paata-retry-[a-f0-9-]{12}$/.test(process.env.RETRY_PROJECT ?? '')
)
  throw Error('Run npm run test:core')
const outfile = join(process.env.RETRY_RESULTS, 'checks.mjs')
await build({
  entryPoints: ['automation/controls/core.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile,
})
await import(pathToFileURL(outfile).href)
