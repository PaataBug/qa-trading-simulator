import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Each process serves exactly one built page. Never resolve a request as a file path.
export function serve(port = 0, target = 'home') {
  const entry = new URL(
    target === 'desk' ? '../review/desk.html' : '../dist/index.html',
    import.meta.url,
  )
  const server = createServer(async (req, res) => {
    if (
      !['GET', 'HEAD'].includes(req.method) ||
      !['/', '/index.html'].includes(req.url.split('?')[0])
    ) {
      res.writeHead(404).end()
      return
    }
    try {
      const page = await readFile(entry)
      res
        .writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        })
        .end(page)
    } catch {
      res
        .writeHead(503)
        .end(
          'Run npm run build' +
            (target === 'desk' ? ':desk' : '') +
            ' before opening this page.',
        )
    }
  })
  return server.listen(port, '127.0.0.1')
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const desk = process.argv[2] === 'desk'
  const server = serve(
    Number(process.env.PORT || (desk ? 4187 : 4186)),
    desk ? 'desk' : 'home',
  )
  server.on('listening', () =>
    console.log('http://127.0.0.1:' + server.address().port + '/'),
  )
}
