import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import assert from 'node:assert/strict'
const original = JSON.parse(readFileSync('src/release.json'))
const changes = [
  ['missing-run', (d) => d.rows.pop()],
  ['missing-observation', (d) => delete d.rows[2].observed],
  ['late-read', (d) => (d.rows[0].observed = 3000)],
  ['reversed-clock', (d) => (d.rows[1].retry = 1290)],
  ['conflicting-open', (d) => (d.rows[3].open = 100)],
  ['extra-order', (d) => d.rows[2].ids.push(302)],
  ['wrong-run', (d) => (d.rows[0].run = d.rows[2].run)],
  ['wrong-fill', (d) => (d.rows[3].fill = 'F-999')],
]
for (const [name, change] of changes) {
  const altered = structuredClone(original)
  change(altered)
  await build({
    entryPoints: ['src/Home.tsx'],
    jsx: 'automatic',
    platform: 'node',
    format: 'esm',
    bundle: true,
    packages: 'external',
    loader: { '.pdf': 'dataurl' },
    outfile: '.build/' + name + '.mjs',
    plugins: [
      {
        name: 'control',
        setup(b) {
          b.onLoad({ filter: /release\.json$/ }, () => ({
            contents: JSON.stringify(altered),
            loader: 'json',
          }))
        },
      },
    ],
  })
  const { Home } = await import('../.build/' + name + '.mjs')
  const markup = renderToStaticMarkup(createElement(Home))
  assert.match(markup, /Decision pending/)
  assert.match(markup, /confirmed duplicate still blocks release/)
  assert.doesNotMatch(
    markup,
    /Release-decision.pdf|Clear retry|I’d clear the corrected retry only/,
  )
  console.log(name, 'withheld decision and PDF')
}
