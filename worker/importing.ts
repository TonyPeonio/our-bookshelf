import { fingerprint, mergeReading, planImport, type KnownSource } from '../shared/plan.ts'
import type { ReaderId, ReadingFields, SourceKind } from '../shared/types.ts'
import { safeCoverUrl } from './lookup.ts'
import type { ImportBody } from './shapes.ts'

export const bump = (db: D1Database) => db.prepare('UPDATE household SET rev = rev + 1 WHERE id = 1')

export async function shelfForMatching(db: D1Database) {
  const { results } = await db
    .prepare('SELECT id, title, authors, isbn, removed_at IS NOT NULL AS removed FROM books')
    .all<{ id: string; title: string; authors: string; isbn: string | null; removed: number }>()
  return results.map((b) => ({ ...b, removed: !!b.removed }))
}

export function putReading(db: D1Database, bookId: string, reader: ReaderId, r: ReadingFields) {
  return db
    .prepare(
      `INSERT OR REPLACE INTO readings (book_id, reader_id, status, started_on, finished_on, rating, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(bookId, reader, r.status, r.startedOn, r.finishedOn, r.rating, r.note)
}

export function putSource(
  db: D1Database,
  s: {
    kind: SourceKind
    externalId: string
    bookId: string
    url?: string | null
    format?: string | null
    current?: boolean
    dueOn?: string | null
    seen?: string | null
  },
) {
  return db
    .prepare(
      `INSERT OR REPLACE INTO sources (kind, external_id, book_id, url, format, current, due_on, seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(s.kind, s.externalId, s.bookId, s.url ?? null, s.format ?? null, s.current === false ? 0 : 1, s.dueOn ?? null, s.seen ?? null)
}

export async function runImport(db: D1Database, body: ImportBody, me: ReaderId | null) {
  const [books, sources, readings] = await Promise.all([
    shelfForMatching(db),
    db.prepare('SELECT kind, external_id AS externalId, book_id AS bookId, seen FROM sources').all<KnownSource>(),
    db
      .prepare(
        `SELECT book_id AS bookId, reader_id AS readerId, status, started_on AS startedOn, finished_on AS finishedOn, rating, note
         FROM readings`,
      )
      .all<ReadingFields & { bookId: string; readerId: ReaderId }>(),
  ])
  const steps = planImport(books, sources.results, body.items)
  // Kept up to date as we go: the same book can appear twice in one file.
  const have = new Map(readings.results.map((r) => [r.bookId + r.readerId, r as ReadingFields]))
  const now = Date.now()
  const work: D1PreparedStatement[] = []
  const count = { add: 0, update: 0, same: 0, leave: 0 }
  const counted = new Set<string>()

  steps.forEach((step, n) => {
    // A book can have a row for each reader. Count it once.
    if (!counted.has(step.bookId)) count[step.do]++
    counted.add(step.bookId)
    if (step.do === 'same' || step.do === 'leave') return
    const { item, bookId } = step
    if (step.do === 'add') {
      work.push(
        db
          .prepare(
            `INSERT INTO books (id, title, authors, series, series_no, isbn, pages, year, genre, cover_url, added_by, added_at, import_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          // Earlier rows get later times, so a list keeps its own order when sorted by newest.
          .bind(bookId, item.title, item.authors, item.series, item.seriesNo, item.isbn, item.pages, item.year, item.genre,
            safeCoverUrl(item.coverUrl), me, now - n, body.importId),
      )
    } else {
      work.push(
        db
          .prepare(
            `UPDATE books SET authors = CASE authors WHEN '' THEN ?2 ELSE authors END, series = coalesce(series, ?3),
               series_no = coalesce(series_no, ?4), isbn = coalesce(isbn, ?5), pages = coalesce(pages, ?6),
               year = coalesce(year, ?7), genre = coalesce(genre, ?8), cover_url = coalesce(cover_url, ?9)
             WHERE id = ?1`,
          )
          .bind(bookId, item.authors, item.series, item.seriesNo, item.isbn, item.pages, item.year, item.genre, safeCoverUrl(item.coverUrl)),
      )
    }
    work.push(putSource(db, { ...item, bookId, seen: fingerprint(item) }))
    if (item.atHome) work.push(putSource(db, { kind: 'home', externalId: bookId, bookId }))
    for (const reader of item.readers) {
      const merged = mergeReading(have.get(bookId + reader) ?? null, item)
      if (!merged) continue
      have.set(bookId + reader, merged)
      work.push(putReading(db, bookId, reader, merged))
    }
  })

  if (body.kuNow) {
    work.push(
      db
        .prepare(`UPDATE sources SET current = external_id IN (SELECT value FROM json_each(?)) WHERE kind = 'ku'`)
        .bind(JSON.stringify(body.kuNow)),
    )
  }
  if (body.libbyUrl) work.push(db.prepare('UPDATE household SET libby_url = ? WHERE id = 1').bind(body.libbyUrl))
  work.push(
    db
      .prepare(
        `INSERT INTO imports (id, kind, at, added, updated) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (id) DO UPDATE SET added = added + ?4, updated = updated + ?5`,
      )
      .bind(body.importId, body.kind, now, count.add, count.update),
    bump(db),
  )
  await db.batch(work)
  return count
}

/** Takes back every book an import added, as if it had never run. */
export async function undoImport(db: D1Database, importId: string): Promise<number> {
  const mine = 'SELECT id FROM books WHERE import_id = ?'
  const results = await db.batch([
    db.prepare(`DELETE FROM readings WHERE book_id IN (${mine})`).bind(importId),
    db.prepare(`DELETE FROM sources WHERE book_id IN (${mine})`).bind(importId),
    db.prepare('DELETE FROM books WHERE import_id = ?').bind(importId),
    db.prepare('DELETE FROM imports WHERE id = ?').bind(importId),
    bump(db),
  ])
  return results[2].meta.changes
}
