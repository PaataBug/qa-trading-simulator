import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
const exercise = process.argv.includes('--exercise')
const outdir = exercise ? '.build/exercise' : '.build/order-lab'
await mkdir(outdir, { recursive: true })
const { outputFiles } = await build({
  entryPoints: [exercise ? 'src/exercise/main.tsx' : 'src/lab/main.tsx'],
  bundle: true,
  jsx: 'automatic',
  minify: true,
  target: 'es2022',
  write: false,
  outdir,
  define: { 'process.env.NODE_ENV': '"production"' },
})
const asset = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text
await writeFile(
  outdir + '/index.html',
  `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#fbfaf5">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'">
<link rel="icon" href="data:,">
<title>Order lab · ${exercise ? 'Retry exercise' : 'Local trading simulation'}</title>
<style>${asset('.css')}</style></head><body><div id="desk"></div><script>${asset('.js')}</script></body></html>`,
)
await build({
  entryPoints: [exercise ? 'lab/exercise/api.ts' : 'lab/api.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  outdir,
  outExtension: { '.js': '.cjs' },
  external: ['pg-native'],
})
