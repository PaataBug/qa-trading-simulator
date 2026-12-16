import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'

// Keep this private, self-contained demo out of the portfolio's static deployment.
const { outputFiles } = await build({
  entryPoints: ['src/desk/main.tsx'],
  bundle: true,
  minify: true,
  target: 'es2022',
  format: 'iife',
  outdir: 'review',
  write: false,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const asset = (ext) => outputFiles.find((file) => file.path.endsWith(ext)).text
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#fbfaf5">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Order lab · Trading desk simulation</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='%23203fb6' stroke-width='2' d='M2 8h19l-5-5M22 16H3l5 5M6 12h12'/%3E%3C/svg%3E">
<style>${asset('.css')}</style>
</head>
<body><div id="desk"></div><noscript>Enable JavaScript to use the simulated trading desk.</noscript><script>${asset('.js')}</script></body>
</html>`
await mkdir('review', { recursive: true })
await writeFile('review/desk.html', html)
console.log(
  'Built review/desk.html (' +
    Math.ceil(Buffer.byteLength(html) / 1024) +
    ' KiB)',
)
