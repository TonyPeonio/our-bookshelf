// A shelf of 70 sample books. `npm run demo` opens it on this computer, away from your own shelf.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openHome } from '../server/home.ts'
import { act, pack } from '../src/home/file.ts'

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

/** Puts the sample shelf in a folder. */
export function fillShelf(folder) {
  const changes = [
    { do: 'setUp', ...demoSetup },
    ...[1, 2].map((reader) => ({ do: 'import', id: 'demo-' + reader, at: Date.now() - 9e8, by: reader, items: demoItems(reader) })),
  ]
  fs.writeFileSync(path.join(folder, 'shelf.json'), pack({ ...changes.reduce((file, c) => act(file, c).file, null), rev: 1 }))
}

if (process.argv[1] === import.meta.filename) {
  const books = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-demo-'))
  fillShelf(books)
  openHome({ site: books, books }).listen(5281, '127.0.0.1')
  process.env.SHELF_HOME = 'http://localhost:5281'
  const { createServer } = await import('vite')
  const vite = await createServer()
  await vite.listen()
  console.log(`Open http://localhost:${vite.config.server.port}\nNothing you change here is kept.`)
  process.on('exit', () => fs.rmSync(books, { recursive: true, force: true }))
  process.on('SIGINT', () => process.exit())
}
