import { Hono, type Context } from 'hono'
import { deleteCookie } from 'hono/cookie'
import type { z } from 'zod'
import { toIsbn13 } from '../shared/isbn.ts'
import { planImport } from '../shared/plan.ts'
import type { ReaderId } from '../shared/types.ts'
import { makeHouseKey, sameSite, signedIn, startSession, tidyKey, tooManyTries, whoIs, type App } from './auth.ts'
import { bump, putReading, putSource, runImport, shelfForMatching, undoImport } from './importing.ts'
import { fetchCover, findDetails, lookupIsbn, safeCoverUrl, searchBooks } from './lookup.ts'
import { addShape, editShape, importShape, readerId, readerShape, readingShape, setupShape } from './shapes.ts'

const app = new Hono<App>().basePath('/api')

class Problem extends Error {
  constructor(
    message: string,
    readonly code: 400 | 401 | 404 | 409 | 429 | 502 = 400,
  ) {
    super(message)
  }
}

app.onError((err, c) => {
  if (err instanceof Problem) return c.json({ error: err.message }, err.code)
  console.error(err)
  return c.json({ error: 'Something went wrong on our side. Try again in a moment.' }, 500)
})
app.notFound((c) => c.json({ error: 'There is nothing at that address.' }, 404))

async function read<T extends z.ZodType>(c: Context<App>, shape: T): Promise<z.output<T>> {
  const parsed = shape.safeParse(await c.req.json().catch(() => null))
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  throw new Problem(`Check ${issue.path.join(' ') || 'what you sent'}: ${issue.message}`)
}

const asReader = (raw: string | undefined): ReaderId => {
  const id = readerId.safeParse(Number(raw))
  if (!id.success) throw new Problem('There is no such reader.', 404)
  return id.data
}

app.use(sameSite)

/* ---------- The front door ---------- */

app.get('/hello', async (c) => {
  const [home, who] = await Promise.all([
    c.env.DB.prepare('SELECT name FROM household WHERE id = 1').first<{ name: string }>(),
    whoIs(c),
  ])
  return c.json({ setUp: !!home, signedIn: !!who, me: who?.me ?? null, name: who ? home?.name : undefined })
})

app.post('/setup', async (c) => {
  const body = await read(c, setupShape)
  const db = c.env.DB
  if (await db.prepare('SELECT 1 FROM household').first()) throw new Problem('This shelf already belongs to someone.', 409)
  const reader = db.prepare('INSERT INTO readers (id, name, ribbon, charm) VALUES (?, ?, ?, ?)')
  await db.batch([
    db.prepare('INSERT INTO household (id, name, house_key, created_at) VALUES (1, ?, ?, ?)').bind(body.name, makeHouseKey(), Date.now()),
    ...body.readers.map((r, i) => reader.bind(i + 1, r.name, r.ribbon, r.charm)),
    await startSession(c, body.me),
  ])
  return c.json({ ok: true })
})

app.post('/join', async (c) => {
  const { key } = (await c.req.json().catch(() => ({}))) as { key?: unknown }
  if (await tooManyTries(c)) throw new Problem('That was a lot of tries. Have a cup of tea and try again in an hour.', 429)
  const home = await c.env.DB.prepare('SELECT house_key FROM household').first<{ house_key: string }>()
  if (!home || tidyKey(String(key ?? '')) !== home.house_key) {
    throw new Problem("That key doesn't fit. Check the words and their order.", 401)
  }
  await (await startSession(c, null)).run()
  return c.json({ ok: true })
})

app.use(signedIn)

app.post('/leave', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(c.get('tokenHash')).run()
  deleteCookie(c, 'shelf', { path: '/' })
  return c.json({ ok: true })
})

app.put('/me/:reader', async (c) => {
  const me = asReader(c.req.param('reader'))
  await c.env.DB.prepare('UPDATE sessions SET reader_id = ? WHERE token_hash = ?').bind(me, c.get('tokenHash')).run()
  return c.json({ me })
})

/* ---------- The whole shelf ---------- */

app.get('/library', async (c) => {
  const db = c.env.DB
  const home = await db.prepare('SELECT rev FROM household').first<{ rev: number }>()
  const tag = `"${home?.rev}-${c.get('me') ?? 0}"`
  if (c.req.header('if-none-match') === tag) return c.body(null, 304)

  // SQLite writes the JSON itself, in pieces, so a big library costs this Worker almost nothing.
  const list = (object: string, from: string) =>
    db.prepare(`SELECT json_group_array(${object}) AS j FROM ${from} GROUP BY rowid / 400`)
  const alive = 'WHERE book_id IN (SELECT id FROM books WHERE removed_at IS NULL)'
  const [house, readers, books, readings, sources] = await db.batch<{ j: string }>([
    db.prepare(`SELECT json_object('rev', rev, 'name', name, 'libbyUrl', libby_url) AS j FROM household`),
    db.prepare(`SELECT json_group_array(json_object('id', id, 'name', name, 'ribbon', ribbon, 'charm', charm)) AS j FROM readers`),
    list(
      `json_object('id', id, 'title', title, 'authors', authors, 'series', series, 'seriesNo', series_no, 'isbn', isbn,
        'pages', pages, 'year', year, 'genre', genre, 'coverUrl', cover_url, 'spine', spine, 'addedBy', added_by,
        'addedAt', added_at, 'lookedUpAt', looked_up_at)`,
      'books WHERE removed_at IS NULL',
    ),
    list(
      `json_object('bookId', book_id, 'readerId', reader_id, 'status', status, 'startedOn', started_on,
        'finishedOn', finished_on, 'rating', rating, 'note', note)`,
      `readings ${alive}`,
    ),
    list(
      `json_object('kind', kind, 'externalId', external_id, 'bookId', book_id, 'url', url, 'format', format,
        'current', json(CASE current WHEN 1 THEN 'true' ELSE 'false' END), 'dueOn', due_on, 'seen', seen)`,
      `sources ${alive}`,
    ),
  ])
  const join = (r: D1Result<{ j: string }>) => `[${r.results.map((x) => x.j.slice(1, -1)).filter(Boolean).join(',')}]`
  const body =
    house.results[0].j.slice(0, -1) +
    `,"me":${c.get('me') ?? 'null'},"readers":${readers.results[0].j},"books":${join(books)},` +
    `"readings":${join(readings)},"sources":${join(sources)}}`
  return c.body(body, 200, { 'content-type': 'application/json', etag: tag, 'cache-control': 'private, no-cache' })
})

/* ---------- Household ---------- */

app.patch('/household', async (c) => {
  const { name } = await read(c, setupShape.pick({ name: true }))
  await c.env.DB.prepare('UPDATE household SET name = ?, rev = rev + 1').bind(name).run()
  return c.json({ ok: true })
})

app.get('/household/key', async (c) => {
  const row = await c.env.DB.prepare('SELECT house_key AS key FROM household').first<{ key: string }>()
  return c.json({ key: row!.key })
})

app.post('/household/key', async (c) => {
  const key = makeHouseKey()
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE household SET house_key = ?').bind(key),
    c.env.DB.prepare('DELETE FROM sessions WHERE token_hash <> ?').bind(c.get('tokenHash')),
  ])
  return c.json({ key })
})

app.patch('/readers/:reader', async (c) => {
  const id = asReader(c.req.param('reader'))
  const r = await read(c, readerShape)
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE readers SET name = ?, ribbon = ?, charm = ? WHERE id = ?').bind(r.name, r.ribbon, r.charm, id),
    bump(c.env.DB),
  ])
  return c.json({ ok: true })
})

/* ---------- Books ---------- */

app.post('/books', async (c) => {
  const { book, home, readBy, wantedBy } = await read(c, addShape)
  const db = c.env.DB
  const [step] = planImport(await shelfForMatching(db), [], [
    { ...book, kind: 'log', externalId: '', readers: [] },
  ])
  const id = step.bookId
  const work: D1PreparedStatement[] = []
  if (step.do === 'add') {
    work.push(
      db
        .prepare(
          `INSERT INTO books (id, title, authors, series, series_no, isbn, pages, year, genre, cover_url, added_by, added_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, book.title, book.authors, book.series, book.seriesNo, book.isbn, book.pages, book.year, book.genre,
          safeCoverUrl(book.coverUrl), c.get('me'), Date.now()),
    )
  } else {
    // Scanning a book you once took off the shelf puts it back.
    work.push(db.prepare('UPDATE books SET removed_at = NULL, isbn = coalesce(isbn, ?) WHERE id = ?').bind(book.isbn, id))
  }
  if (home) work.push(putSource(db, { kind: 'home', externalId: id, bookId: id }))
  const mark = (reader: ReaderId, status: 'read' | 'want') =>
    db
      .prepare(
        `INSERT INTO readings (book_id, reader_id, status) VALUES (?1, ?2, ?3)
         ON CONFLICT DO UPDATE SET status = CASE ?3 WHEN 'read' THEN 'read' ELSE status END`,
      )
      .bind(id, reader, status)
  for (const r of readBy) work.push(mark(r, 'read'))
  for (const r of wantedBy) work.push(mark(r, 'want'))
  await db.batch([...work, bump(db)])
  return c.json({ id, already: step.do === 'update' })
})

const COLUMNS = {
  title: 'title', authors: 'authors', series: 'series', seriesNo: 'series_no', isbn: 'isbn', pages: 'pages', year: 'year',
  genre: 'genre', coverUrl: 'cover_url', spine: 'spine',
} as const

app.patch('/books/:id', async (c) => {
  const sent = (await c.req.raw.clone().json().catch(() => ({}))) as Record<string, unknown>
  const edit = await read(c, editShape)
  const fields = (Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]).filter((k) => k in sent)
  if (!fields.length) return c.json({ ok: true })
  if (edit.coverUrl && !safeCoverUrl(edit.coverUrl)) {
    throw new Problem('Covers can come from Open Library, Google Books, Amazon or Libby links.')
  }
  const values = fields.map((k) => (k === 'coverUrl' ? safeCoverUrl(edit.coverUrl) : edit[k]) ?? null)
  const [done] = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE books SET ${fields.map((k) => COLUMNS[k] + ' = ?').join(', ')} WHERE id = ?`).bind(...values, c.req.param('id')),
    bump(c.env.DB),
  ])
  if (!done.meta.changes) throw new Problem("That book isn't on the shelf any more.", 404)
  return c.json({ ok: true })
})

app.delete('/books/:id', async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE books SET removed_at = ? WHERE id = ?').bind(Date.now(), c.req.param('id')),
    bump(c.env.DB),
  ])
  return c.json({ ok: true })
})

app.post('/books/:id/restore', async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE books SET removed_at = NULL WHERE id = ?').bind(c.req.param('id')),
    bump(c.env.DB),
  ])
  return c.json({ ok: true })
})

app.put('/books/:id/readings/:reader', async (c) => {
  const reader = asReader(c.req.param('reader'))
  const r = await read(c, readingShape)
  await c.env.DB.batch([putReading(c.env.DB, c.req.param('id'), reader, r), bump(c.env.DB)])
  return c.json({ ok: true })
})

app.delete('/books/:id/readings/:reader', async (c) => {
  const reader = asReader(c.req.param('reader'))
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM readings WHERE book_id = ? AND reader_id = ?').bind(c.req.param('id'), reader),
    bump(c.env.DB),
  ])
  return c.json({ ok: true })
})

app.put('/books/:id/home', async (c) => {
  const id = c.req.param('id')
  await c.env.DB.batch([putSource(c.env.DB, { kind: 'home', externalId: id, bookId: id }), bump(c.env.DB)])
  return c.json({ ok: true })
})

app.delete('/books/:id/home', async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM sources WHERE kind = 'home' AND book_id = ?`).bind(c.req.param('id')),
    bump(c.env.DB),
  ])
  return c.json({ ok: true })
})

/* ---------- Finding out about books ---------- */

app.get('/lookup/isbn/:isbn', async (c) => {
  const isbn = toIsbn13(c.req.param('isbn'))
  if (!isbn) throw new Problem("That isn't a book number. Look for 13 digits starting with 978 or 979.")
  const book = await lookupIsbn(c.env, isbn)
  if (!book) throw new Problem("Nobody seems to know that one yet. You can type its title in instead.", 404)
  return c.json({ book })
})

app.get('/lookup/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 200)
  return c.json({ books: q.length < 2 ? [] : await searchBooks(c.env, q) })
})

/** Finds a cover and the missing details for one book. The app asks for these one at a time. */
app.post('/books/:id/details', async (c) => {
  const db = c.env.DB
  const id = c.req.param('id')
  const book = await db.prepare('SELECT title, authors, isbn FROM books WHERE id = ?').bind(id)
    .first<{ title: string; authors: string; isbn: string | null }>()
  if (!book) throw new Problem("That book isn't on the shelf any more.", 404)
  const more = await findDetails(c.env, book)
  await db.batch([
    db
      .prepare(
        `UPDATE books SET looked_up_at = ?2, authors = CASE authors WHEN '' THEN ?3 ELSE authors END,
           series = coalesce(series, ?4), series_no = coalesce(series_no, ?5), isbn = coalesce(isbn, ?6),
           pages = coalesce(pages, ?7), year = coalesce(year, ?8), genre = coalesce(genre, ?9), cover_url = coalesce(cover_url, ?10)
         WHERE id = ?1`,
      )
      .bind(id, Date.now(), more?.authors ?? '', more?.series ?? null, more?.seriesNo ?? null, more?.isbn ?? null,
        more?.pages ?? null, more?.year ?? null, more?.genre ?? null, safeCoverUrl(more?.coverUrl)),
    bump(db),
  ])
  return c.json({ found: !!more })
})

/** Pictures for search results, before a book is on the shelf. */
app.get('/covers', (c) => {
  const url = safeCoverUrl(c.req.query('url'))
  return url ? fetchCover(url.replace(/-L\.jpg$/, '-M.jpg')) : c.body(null, 404)
})

app.get('/covers/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT cover_url FROM books WHERE id = ?').bind(c.req.param('id')).first<{ cover_url: string | null }>()
  const url = safeCoverUrl(row?.cover_url)
  return url ? fetchCover(url) : c.body(null, 404)
})

/* ---------- Bringing books in ---------- */

app.post('/import', async (c) => c.json(await runImport(c.env.DB, await read(c, importShape), c.get('me'))))

app.post('/import/:id/undo', async (c) => c.json({ removed: await undoImport(c.env.DB, c.req.param('id')) }))

/** Fetches a Libby timeline link, because Libby's server doesn't let other sites' pages read it. */
app.post('/libby', async (c) => {
  const { url: raw } = (await c.req.json().catch(() => ({}))) as { url?: string }
  let url: URL
  try {
    url = new URL(String(raw).trim())
  } catch {
    throw new Problem("That doesn't look like a link. It should start with https://share.libbyapp.com")
  }
  if (url.protocol !== 'https:' || url.hostname !== 'share.libbyapp.com') {
    throw new Problem('A Libby timeline link starts with https://share.libbyapp.com')
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json, text/csv' } }).catch(() => null)
  if (!res?.ok) throw new Problem("Libby didn't answer for that link. Export the timeline again and paste the new link.", 502)
  if (!/(^|\.)libbyapp\.com$/.test(new URL(res.url || url).hostname)) throw new Problem('That link led somewhere else.')
  const text = await res.text()
  if (text.length > 8_000_000) throw new Problem('That timeline is too big to read in one go.')
  return c.json({ text })
})

export default app
