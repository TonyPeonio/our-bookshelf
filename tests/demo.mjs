// A shelf of 70 sample books. `npm run demo` opens it on this computer, away from your own shelf.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { act, pack } from '../src/home/file.ts'
import { TestHome } from './home.ts'

const books = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'demo-books.json'), 'utf8'))
const STATUS = { r: 'read', w: 'want', g: 'reading', s: 'stopped' }

const reading = (code, i) => {
  if (!code) return { status: null }
  const status = STATUS[code[0]]
  const when = new Date(Date.now() - ((i * 37) % 900) * 86400000).toISOString().slice(0, 10)
  return { status, rating: Number(code.slice(1)) || null, finishedOn: status === 'read' ? when : null, startedOn: status === 'reading' ? when : null }
}

/** One import per reader, the way real logs arrive. */
export const demoItems = (reader) =>
  books
    .map(([title, authors, pages, genre, isbn, a, b, series, seriesNo], i) => ({
      kind: 'log', externalId: `demo-${reader}-${i}`, title, authors, pages, genre, isbn, series, seriesNo, readers: [reader], atHome: i % 3 !== 0,
      ...reading(reader === 1 ? a : b, i + reader * 7),
    }))
    .filter((x) => reader === 1 || x.status)

export const demoSetup = {
  name: 'The hearth shelf',
  readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'honey', charm: 'moon' }],
}

/** Puts up the sample shelf, with an invite of its own. */
export function fillShelf(home) {
  const changes = [
    { do: 'setUp', ...demoSetup },
    ...[1, 2].map((reader) => ({ do: 'import', id: 'demo-' + reader, at: Date.now() - 9e8, by: reader, items: demoItems(reader) })),
  ]
  home.files.set('key', 'shelf_' + 'sample'.repeat(6).slice(0, 32))
  home.shelf = pack({ ...changes.reduce((file, c) => act(file, c).file, null), rev: 1 })
}

if (process.argv[1] === import.meta.filename) {
  const home = new TestHome()
  home.site = 'http://localhost:5178'
  fillShelf(home)
  http
    .createServer(async (req, res) => {
      const parts = []
      for await (const part of req) parts.push(part)
      const a = await home.answer(new Request('http://localhost:5281' + req.url, { method: req.method, headers: req.headers, body: parts.length ? Buffer.concat(parts) : undefined }))
      res.writeHead(a.status, Object.fromEntries(a.headers)).end(Buffer.from(await a.arrayBuffer()))
    })
    .listen(5281, '127.0.0.1')
  process.env.SHELF_BOOKS = 'http://localhost:5281'
  const { createServer } = await import('vite')
  const vite = await createServer()
  await vite.listen()
  console.log(`Open http://localhost:${vite.config.server.port}/#key=${home.key}\nNothing you change here is kept.`)
}
