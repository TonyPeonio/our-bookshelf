// Fills an empty local shelf with sample books: `npm run dev`, then `npm run demo` in another terminal.
import fs from 'node:fs'
import path from 'node:path'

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
  me: 1,
}

/** Returns the cookie of the signed-in demo reader. */
export async function fillShelf(origin) {
  let cookie = ''
  const call = async (method, where, body) => {
    const res = await fetch(origin + '/api' + where, { method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`${where}: ${(await res.json()).error}`)
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie
    return res.json()
  }
  await call('POST', '/setup', demoSetup)
  for (const reader of [1, 2]) await call('POST', '/import', { importId: crypto.randomUUID(), kind: 'log', items: demoItems(reader) })
  return cookie
}

if (process.argv[1] === import.meta.filename) {
  const origin = process.argv[2] ?? 'http://localhost:5178'
  const cookie = await fillShelf(origin)
  const key = (await (await fetch(origin + '/api/household/key', { headers: { cookie } })).json()).key
  console.log(`Done. Open ${origin}/#key=${key}`)
}
