import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import assert from 'node:assert/strict'

const read = (p) => readFile(p, 'utf8')
const cards = JSON.parse(await read('src/featured/cards.json'))
const out = 'review/featured/'
const site = out + 'site/'
// Pin the released covers. Re-rendering the SVG on another OS can change the fonts and URLs.
const release = JSON.parse(await read('docs/release-files.json'))
for (const dir of [site + 'investigation', site + 'images'])
  await mkdir(dir, { recursive: true })
for (const card of [cards[0], cards[2]]) {
  const path = Object.keys(release).find((name) =>
    name.startsWith('images/' + card.slug + '-'),
  )
  assert(path, 'Missing cover for ' + card.slug)
  card.file = path.slice('images/'.length)
  const image = await readFile('src/featured/' + card.file)
  assert.equal(createHash('sha256').update(image).digest('hex'), release[path])
  await writeFile(site + path, image)
}

const escape = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
function head(html, card, sub) {
  const url = 'https://paatabug.dev/' + (sub ? 'investigation/' : '')
  const img = 'https://paatabug.dev/images/' + card.file
  const canonical = '<link rel="canonical" href="' + url + '">'
  const tags = {
    'og:type': 'website',
    'og:url': url,
    'og:title': card.title,
    'og:description': card.description,
    'og:image': img,
    'og:image:width': '2400',
    'og:image:height': '1256',
    'og:image:alt': card.alt,
  }
  return html.replace(
    /<meta name="description".*?<\/title>/s,
    () =>
      '<meta name="description" content="' +
      escape(card.short) +
      '">\n<title>' +
      escape(card.title) +
      ' — Paata Bugianishvili</title>\n' +
      (sub ? '' : canonical + '\n') +
      Object.entries(tags)
        .map(
          ([key, value]) =>
            (sub && key === 'og:url' ? canonical + '\n' : '') +
            '<meta property="' +
            key +
            '" content="' +
            escape(value) +
            '">',
        )
        .join('\n'),
  )
}
const html = await read('dist/index.html')
await writeFile(site + 'index.html', head(html, cards[0], false))
const options = {
  bundle: true,
  jsx: 'automatic',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
}
await build({
  ...options,
  entryPoints: ['src/InvestigationEntry.tsx'],
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: '.build/investigation.mjs',
})
const { InvestigationEntry } = await import('../.build/investigation.mjs')
const markup = renderToString(createElement(InvestigationEntry))
const { outputFiles } = await build({
  ...options,
  entryPoints: ['src/entry.tsx', 'src/entry.css'],
  outdir: '.build',
  minify: true,
  write: false,
  legalComments: 'inline',
})
const asset = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text
// The standalone investigation shares the base layout but has no certificate section.
const shared = await build({
  bundle: true,
  target: 'es2022',
  entryPoints: ['src/home.css'],
  minify: true,
  write: false,
  plugins: [
    {
      name: 'standalone-styles',
      setup(builder) {
        builder.onLoad({ filter: /training\.css$/ }, () => ({
          contents: '',
          loader: 'css',
        }))
        builder.onLoad({ filter: /theme\.css$/ }, async ({ path }) => ({
          contents: (await read(path)).replace(
            /#training[^{}]*\{[^{}]*\}/g,
            '',
          ),
          loader: 'css',
        }))
      },
    },
  ],
})
const baseHead = html
  .split('</head>')[0]
  .replace(
    /<style>.*?<\/style>/s,
    () => '<style>' + shared.outputFiles[0].text + '</style>',
  )
const page =
  head(baseHead, cards[2], true) +
  '<style>' +
  asset('.css') +
  '</style></head>\n<body><div id="app">' +
  markup +
  '</div><script>' +
  asset('.js') +
  '</script></body></html>'
await writeFile(site + 'investigation/index.html', page)
for (const [name, expected] of Object.entries(release)) {
  const actual = createHash('sha256')
    .update(await readFile(site + name))
    .digest('hex')
  assert.equal(actual, expected, 'Release mismatch for ' + name)
}
console.log(
  'Both HTML pages and both covers match the released SHA-256 values.',
)
