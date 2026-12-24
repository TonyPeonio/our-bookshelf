// A shelf of 70 sample books. `npm run demo` opens it on this computer, next to a pretend GitHub.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { act, pack } from '../src/home/file.ts'
import { FakeGitHub, KEY } from './github.ts'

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

/** Puts the sample shelf in a pretend GitHub. */
export function fillShelf(github) {
  const changes = [
    { do: 'setUp', ...demoSetup },
    ...[1, 2].map((reader) => ({ do: 'import', id: 'demo-' + reader, at: Date.now() - 9e8, by: reader, items: demoItems(reader) })),
  ]
  github.save('shelf.json', pack({ ...changes.reduce((file, c) => act(file, c).file, null), rev: 1 }), 'Sample books')
}

if (process.argv[1] === import.meta.filename) {
  const github = new FakeGitHub()
  fillShelf(github)
  http
    .createServer(async (req, res) => {
      let body = ''
      for await (const part of req) body += part
      const a = github.answer({ method: req.method, url: 'http://localhost' + req.url, headers: req.headers, body })
      res.writeHead(a.status, a.headers).end(a.body)
    })
    .listen(5179)
  process.env.VITE_GITHUB_API = 'http://localhost:5179'
  const { createServer } = await import('vite')
  const vite = await createServer()
  await vite.listen()
  console.log(`Open http://localhost:${vite.config.server.port}/#key=${KEY}\nNothing you change here is kept.`)
}
