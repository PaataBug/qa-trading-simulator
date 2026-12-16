import { build } from 'esbuild'
import './check-memo.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'

const options = {
  bundle: true,
  loader: { '.pdf': 'dataurl' },
  jsx: 'automatic',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
}
// The homepage stays readable without JavaScript. Ship only one portable HTML file.
await build({
  ...options,
  entryPoints: ['src/Home.tsx'],
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: '.build/static.mjs',
})
const { Home } = await import('../.build/static.mjs')
const markup = renderToString(createElement(Home))
const { outputFiles } = await build({
  ...options,
  entryPoints: ['src/client.tsx', 'src/home.css'],
  outdir: 'dist',
  minify: true,
  write: false,
  legalComments: 'inline',
})
const asset = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#fbfaf5">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'">
<meta name="robots" content="noindex,nofollow">
<meta name="description" content="Paata Bugianishvili, Senior QA Engineer and QA Lead in Tbilisi. Investigate a fictional trading order and see how I approach release decisions.">
<title>Paata Bugianishvili — Senior QA Engineer &amp; QA Lead</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23203fb6'/%3E%3Ctext x='8' y='25' fill='%23fbfaf5' font-family='Georgia,serif' font-size='26'%3EP%3C/text%3E%3C/svg%3E">
<script>
(()=>{let pref='System'
try{const v=localStorage.getItem('qa-portfolio-appearance');if(v==='Light'||v==='Dark')pref=v}catch{}
const dark=pref==='Dark'||(pref==='System'&&matchMedia('(prefers-color-scheme: dark)').matches)
document.documentElement.dataset.preference=pref
document.documentElement.dataset.theme=dark?'dark':'light'
if(dark)document.querySelector('meta[name="theme-color"]').content='#13181e'
})()
</script>
<style>${asset('.css')}</style>
</head>
<body><div id="app">${markup}</div><script>${asset('.js')}</script></body>
</html>`
await mkdir('dist', { recursive: true })
await writeFile('dist/index.html', html)
console.log(
  'Built dist/index.html (' +
    Math.ceil(Buffer.byteLength(html) / 1024) +
    ' KiB)',
)

await mkdir('review/candidate/site', { recursive: true })
await writeFile('review/candidate/site/index.html', html)
