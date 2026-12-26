import { parseDay } from './dates.ts'
import { knownGenre } from './genre.ts'
import { toIsbn13 } from './isbn.ts'
import { readStatus, type Cell } from './log.ts'
import { splitSeries } from './match.ts'
import { timesRead, type Book, type ImportItem, type ReaderId, type ReadingFields, type Status } from './types.ts'

const text = (c: Cell) => (c === null || c === undefined || c instanceof Date ? '' : String(c).replace(/\s+/g, ' ').trim())

/** Whether a spreadsheet is the list that Goodreads itself makes. */
export const isGoodreads = (rows: Cell[][]): boolean => ['Book Id', 'Title', 'Exclusive Shelf'].every((h) => rows[0]?.some((c) => text(c) === h))

const SIGNS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' }
/** Reviews come with the marks of a web page in them. */
const plainReview = (c: Cell) =>
  (typeof c === 'string' ? c : '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&(#?\w+);/g, (all, name: string) => SIGNS[name] ?? all).trim().slice(0, 4000)

/** Reads the file from "Export Library" on Goodreads. */
export function parseGoodreads(rows: Cell[][], reader: ReaderId): ImportItem[] {
  if (!isGoodreads(rows)) throw new Error('That isn’t a list from Goodreads. Look for a file called goodreads_library_export.csv.')
  const at = new Map(rows[0].map((c, i) => [text(c), i]))
  return rows.slice(1).flatMap((row) => {
    const get = (name: string): Cell => row[at.get(name) ?? -1]
    const [id, raw] = [text(get('Book Id')), text(get('Title'))]
    if (!id || !raw) return []
    const { title, series, seriesNo } = splitSeries(raw)
    const finishedOn = parseDay(get('Date Read'))
    const count = Number(text(get('Read Count'))) || 0
    // Their own shelves, such as "did-not-finish", say something too. "owned" doesn't.
    const status: Status | null = readStatus(text(get('Exclusive Shelf')).replace(/-/g, ' ')) ?? (finishedOn || count ? 'read' : null)
    const stars = Number(text(get('My Rating'))) || 0
    const number = (name: string) => Number(text(get(name))) || null
    return [{
      kind: 'goodreads' as const, externalId: id, url: `https://www.goodreads.com/book/show/${encodeURIComponent(id)}`,
      title: title.slice(0, 400), authors: text(get('Author')).slice(0, 300), series,
      // "#1-3" is several books in one.
      seriesNo: /#\s*\d+\s*[-–]\s*\d/.test(raw) ? null : seriesNo,
      isbn: toIsbn13(get('ISBN13')) ?? toIsbn13(get('ISBN')), pages: number('Number of Pages'), year: number('Original Publication Year') ?? number('Year Published'),
      genre: text(get('Bookshelves')).split(/\s*,\s*/).map((s) => knownGenre(s.replace(/-/g, ' '))).find(Boolean) ?? null,
      readers: [reader], status, finishedOn: status === 'want' ? null : finishedOn, rating: stars ? stars * 2 : null, note: plainReview(get('My Review')) || null,
      times: count > 1 ? count : null, atHome: Number(text(get('Owned Copies'))) > 0,
    }]
  })
}

/** What Goodreads wants to know about one book. */
export interface Outgoing {
  book: Pick<Book, 'id' | 'title' | 'authors' | 'pages' | 'year' | 'addedAt'>
  reading: ReadingFields
  /** An ISBN, or else the number that Amazon gave the Kindle book. */
  number: string | null
}

/** Goodreads has three shelves that everyone has. It would put any other book under Read. */
const SHELVES: Partial<Record<Status, string>> = { read: 'read', reading: 'currently-reading', want: 'to-read' }
export const canGo = (status: Status) => status in SHELVES

const COLUMNS: [string, (o: Outgoing) => string | number | null | undefined][] = [
  ['Title', (o) => o.book.title],
  ['Author', (o) => o.book.authors.split(/\s*[,;]\s*/)[0]],
  ['ISBN', (o) => o.number],
  // Whole stars only, so three and a half hearts are four stars.
  ['My Rating', (o) => Math.round((o.reading.rating ?? 0) / 2)],
  ['Average Rating', () => null],
  ['Publisher', () => null],
  ['Binding', () => null],
  ['Number of Pages', (o) => o.book.pages],
  ['Year Published', (o) => o.book.year],
  ['Original Publication Year', (o) => o.book.year],
  // "2024" alone isn't a day, and it is no use making one up.
  ['Date Read', (o) => (o.reading.status === 'read' && o.reading.finishedOn?.length === 10 ? o.reading.finishedOn.replace(/-/g, '/') : null)],
  ['Date Added', (o) => new Date(o.book.addedAt).toISOString().slice(0, 10).replace(/-/g, '/')],
  // It needs both of these to believe that a book hasn't been read yet.
  ['Bookshelves', (o) => SHELVES[o.reading.status]],
  ['Exclusive Shelf', (o) => SHELVES[o.reading.status]],
  ['My Review', (o) => o.reading.note?.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\r?\n/g, '<br/>')],
  ['Read Count', (o) => timesRead(o.reading)],
]
const quoted = (v: unknown) => (/[",\r\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''))

/** A list that Goodreads can import. */
export const toGoodreads = (books: Outgoing[]): string =>
  [COLUMNS.map(([name]) => name), ...books.map((b) => COLUMNS.map(([, say]) => say(b)))].map((row) => row.map(quoted).join(',')).join('\r\n') + '\r\n'
