import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import assert from 'node:assert/strict'
const data = JSON.parse(readFileSync('src/recordings.json'))
for (const mode of ['hidden', 'corrected', 'defect']) {
  const test = structuredClone(data)
  delete test.runs.find((a) => a.mode === mode).observedMs
  await build({
    entryPoints: ['src/Home.tsx'],
    jsx: 'automatic',
    platform: 'node',
    packages: 'external',
    bundle: true,
    loader: { '.pdf': 'dataurl' },
    format: 'esm',
    outfile: '.build/incomplete-' + mode + '.mjs',
    plugins: [
      {
        name: 'missing',
        setup(b) {
          b.onLoad({ filter: /recordings\.json$/ }, () => ({
            contents: JSON.stringify(test),
            loader: 'json',
          }))
        },
      },
    ],
  })
  const { Home } = await import('../.build/incomplete-' + mode + '.mjs')
  const doc = renderToStaticMarkup(createElement(Home))
  assert.match(doc, /Inconclusive/)
  assert.doesNotMatch(
    doc.split('<section class="history"')[0],
    /A17.json|I’d hold the release|Passed|corrected retry passed/,
  )
  console.log(mode, 'missing observation → inconclusive')
}
