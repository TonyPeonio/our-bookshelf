// A shelf of 70 sample books. `npm run demo` opens it on this computer, away from your own shelf.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { act, pack } from '../src/home/file.ts'
import { TestHome } from './home.ts'

const books = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'demo-books.json'), 'utf8'))
/** When each was first published, in the same order. */
const YEARS = [
  1937, 2020, 2018, 1815, 1817, 1813, 1965, 1969, 1968, 1971, 1972, 1911, 1972, 1908, 1986, 2011, 2019, 2022, 2020, 2021, 2011, 1992, 1989, 1987, 1988, 1990, 1871, 1847,
  1938, 1939, 1934, 2020, 1935, 2023, 2014, 2022, 2005, 2021, 1989, 2013, 2020, 2015, 2014, 2017, 2018, 2018, 2007, 2010, 2014, 2006, 2014, 1989, 1984, 2015, 2022, 2019,
  1908, 1868, 1844, 1818, 1897, 2021, 2014, 2022, 2016, 2020, 2005, 2021, 1999, 2015,
]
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
      kind: 'log', externalId: `demo-${reader}-${i}`, title, authors, pages, genre, isbn, year: YEARS[i], series, seriesNo, readers: [reader], atHome: i % 3 !== 0,
      ...reading(reader === 1 ? a : b, i + reader * 7),
    }))
    .filter((x) => reader === 1 || x.status)

export const demoSetup = {
  name: 'The hearth shelf',
  readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'honey', charm: 'moon' }],
}

const samples = () => [
  ...[1, 2].map((reader) => ({ do: 'import', id: 'demo-' + reader, at: Date.now() - 9e8, by: reader, items: demoItems(reader) })),
  { do: 'card', card: { id: 'town', name: 'Town library', colour: 'lagoon' } },
  { do: 'card', card: { id: 'college', name: 'College library', colour: 'barn' } },
  // Every third book isn't at home.
  ...books.flatMap((_, i) => (i % 3 ? [] : [{ do: 'borrowed', id: 'demo-1-' + i, card: i % 2 ? 'town' : 'college', yes: true }])),
]

/** Puts up the sample shelf, or one with books of your choosing, with an invite of its own. */
export function fillShelf(home, books = samples()) {
  const changes = [{ do: 'setUp', ...demoSetup }, ...books]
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
