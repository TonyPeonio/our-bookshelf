import { tidyGenre } from '../../shared/genre.ts'
import { toIsbn13 } from '../../shared/isbn.ts'
import { sameSeries, titleKeys } from '../../shared/match.ts'
import { fingerprint, mergeReading, planImport, type Step } from '../../shared/plan.ts'
import type { Book, Card, FoundBook, ImportItem, Reader, ReaderId, Reading, ReadingFields, RemovedBook, Source } from '../../shared/types.ts'
import { cardOf, libraryCard } from './cards.ts'
import { safeCoverUrl } from './covers.ts'
import { readBefore } from './own.ts'
import type { InSeries } from './series.ts'

/** A book as it is saved. Books taken off the shelf stay in the file, so they can be put back. */
export interface StoredBook extends Book {
  importId: string | null
  removedAt: number | null
}

/** The whole shelf: one file, kept by the program in worker/home.ts. */
export interface ShelfFile {
  version: 1
  /** Goes up by one with every save, so an old copy is never mistaken for a new one. */
  rev: number
  name: string
  libbyUrl: string | null
  readers: Reader[]
  cards: Card[]
  /** What a reader took away from a book, so that an import doesn't put it back: a mark is book/reader, a library card is book/card. */
  unmarked: string[]
  /** Rows of a list that a reader left out, so that they start left out the next time. */
  skipped: string[]
  books: StoredBook[]
  readings: Reading[]
  sources: Source[]
}

/**
 * Everything that can happen to the shelf. Changes are plain data, so they can wait on the device
 * without a connection, and be made again on top of whatever the other reader saved meanwhile.
 * Making the same change twice does no harm.
 */
export type Change =
  | { do: 'setUp'; name: string; readers: Omit<Reader, 'id'>[] }
  | { do: 'rename'; name: string }
  | { do: 'reader'; reader: Reader }
  | { do: 'add'; id: string; at: number; by: ReaderId | null; book: FoundBook; home: boolean; readBy: ReaderId[]; card?: string | null }
  | ({ do: 'series'; id: string; at: number; by: ReaderId | null } & WholeSeries)
  | { do: 'edit'; id: string; edit: Partial<Book> }
  | { do: 'found'; id: string; at: number; more: FoundBook | null }
  | { do: 'countries'; of: Record<string, string> }
  | { do: 'inSeries'; of: InSeries }
  | { do: 'dress'; ids: string[]; spine: string }
  /** Genres for books that have none. With `chosen` a reader said so, and then it counts for all of them. */
  | { do: 'genres'; of: Record<string, string>; chosen?: true }
  /** Books that come before one that this reader has read, in the same series. */
  | { do: 'earlier'; reader: ReaderId; ids: string[] }
  | { do: 'card'; card: Card }
  | { do: 'borrowed'; id: string; card: string; yes: boolean }
  | { do: 'remove'; id: string; at: number }
  | { do: 'putBack'; id: string }
  | { do: 'home'; id: string; home: boolean }
  | { do: 'reading'; id: string; reader: ReaderId; fields: ReadingFields | null }
  | { do: 'import'; id: string; at: number; by: ReaderId | null; items: ImportItem[]; kuNow?: string[]; libbyUrl?: string; skipped?: string[] }
  | { do: 'undoImport'; id: string }

/** The rest of a series, picked from a list instead of scanned. */
export interface WholeSeries {
  name: string
  add: FoundBook[]
  /** The ones on the shelf already. `mark` says that these have been read too. */
  have: { id: string; seriesNo: string | null; mark: boolean }[]
  home: boolean
  readBy: ReaderId[]
  card?: string | null
}

export interface Counts {
  add: number
  update: number
  same: number
  leave: number
}
export type Outcome<C extends Change> = C extends { do: 'add' }
  ? { id: string; already: boolean }
  : C extends { do: 'import' }
    ? Counts
    : C extends { do: 'series' }
      ? { added: number; back: string[] }
      : undefined

const BLANK_BOOK = {
  authors: '', series: null, seriesNo: null, isbn: null, pages: null, year: null, genre: null, country: null, coverUrl: null, spine: null, seriesSpine: null, cards: null,
  addedBy: null, addedAt: 0, lookedUpAt: null, importId: null, removedAt: null,
}
const BLANK_READING = { startedOn: null, finishedOn: null, rating: null, note: null, times: null }
const BLANK_SOURCE = { url: null, format: null, current: true, dueOn: null, seen: null }

/* ---------- To and from text ---------- */

/** One line for each book, without the blanks, so the file stays small and its history is easy to read. */
export function pack(f: ShelfFile): string {
  const lean = (o: unknown) => JSON.stringify(o, (_, v) => (v === null ? undefined : v))
  const list = (name: string, items: unknown[]) => `"${name}":[${items.map((i) => '\n' + lean(i)).join(',')}\n]`
  const { books, readings, sources, ...rest } = f
  return `${lean(rest).slice(0, -1)},\n${list('books', books)},\n${list('readings', readings)},\n${list('sources', sources)}}\n`
}

export function unpack(text: string): ShelfFile {
  const f = JSON.parse(text) as ShelfFile
  if (f?.version !== 1 || ![f.readers, f.books, f.readings, f.sources].every(Array.isArray)) {
    throw new Error('The saved shelf is in a form this page doesn’t understand. Reload to get the newest version.')
  }
  return {
    ...f,
    libbyUrl: f.libbyUrl ?? null,
    cards: f.cards ?? [],
    unmarked: f.unmarked ?? [],
    skipped: f.skipped ?? [],
    books: f.books.map((b) => ({ ...BLANK_BOOK, ...b })),
    readings: f.readings.map((r) => ({ ...BLANK_READING, ...r })),
    sources: f.sources.map((s) => ({ ...BLANK_SOURCE, ...s })),
  }
}

/* ---------- Making changes ---------- */

const EDITABLE = ['title', 'authors', 'series', 'seriesNo', 'isbn', 'pages', 'year', 'genre', 'country', 'coverUrl', 'spine'] as const

const newBook = (id: string, b: FoundBook, more: Pick<StoredBook, 'addedAt' | 'addedBy' | 'importId'>): StoredBook => ({
  ...BLANK_BOOK, ...more, id, title: b.title.trim(), authors: b.authors?.trim() ?? '', series: b.series || null, seriesNo: b.seriesNo || null,
  isbn: b.isbn ? toIsbn13(b.isbn) : null, pages: b.pages || null, year: b.year || null, genre: tidyGenre(b.genre), country: b.country || null, coverUrl: safeCoverUrl(b.coverUrl),
})

/** Fills in only what isn't known yet. */
const fillIn = (b: StoredBook, more: FoundBook): StoredBook => ({
  ...b,
  authors: b.authors || more.authors || '', series: b.series ?? (more.series || null), seriesNo: b.seriesNo ?? (more.seriesNo || null),
  isbn: b.isbn ?? (more.isbn || null), pages: b.pages ?? (more.pages || null), year: b.year ?? (more.year || null),
  genre: b.genre ?? tidyGenre(more.genre), country: b.country ?? (more.country || null), coverUrl: b.coverUrl ?? safeCoverUrl(more.coverUrl),
})

/** A log is kept by hand, so where it says an author is from beats what was looked up. */
const fromImport = (b: StoredBook, item: ImportItem): StoredBook => ({ ...fillIn(b, item), ...(item.kind === 'log' && item.country ? { country: item.country } : {}) })

/** Puts right a book that had the wrong author. Its cover was looked up by that name, so it is looked up again. */
const putRight = (b: StoredBook, item: ImportItem): StoredBook =>
  fromImport({ ...b, authors: item.authors, series: null, seriesNo: null, isbn: null, coverUrl: null, spine: null, lookedUpAt: null }, item)

/** Says that it was borrowed with these cards too. */
const tuckIn = (b: StoredBook, cards: string[]): StoredBook =>
  cards.every((c) => b.cards?.includes(c)) ? b : { ...b, cards: [...new Set([...(b.cards ?? []), ...cards])] }

const homeSource = (id: string): Source => ({ ...BLANK_SOURCE, kind: 'home', externalId: id, bookId: id })
const markOf = (bookId: string, what: ReaderId | string) => bookId + '/' + what
/** One row of a list, the same one every time the list comes in. */
export const rowKey = (i: Pick<ImportItem, 'kind' | 'externalId'>) => i.kind + '/' + i.externalId
/** The same row, without saying whether it was read. */
export const withoutMark = (i: ImportItem): ImportItem => ({ ...i, status: null, finishedOn: null, times: null })
const forMatching = (books: StoredBook[]) => books.map(({ id, title, authors, isbn, series, seriesNo, removedAt }) => ({ id, title, authors, isbn, series, seriesNo, removed: !!removedAt }))

/** What an import would do, going by all that is saved: also the books that were taken off. */
export const planFor = (f: ShelfFile, items: ImportItem[], newId?: () => string): Step[] => planImport(forMatching(f.books), f.sources, items, f.readings, newId)

/**
 * A mark that a reader took away doesn't come back because a loan changed. It is brought in without one, unless they say so.
 * A book log is written by hand, so a row that has changed there still counts.
 */
export function leaveUnmarked(f: ShelfFile, items: ImportItem[]): ImportItem[] {
  if (!f.unmarked.length) return items
  const unmarked = new Set(f.unmarked)
  const seen = new Map(f.sources.map((s) => [rowKey(s as Pick<ImportItem, 'kind' | 'externalId'>), s.seen]))
  const steps = planFor(f, items)
  return items.map((item, i) => {
    if (!item.status || steps[i].do !== 'update' || !item.readers.every((r) => unmarked.has(markOf(steps[i].bookId, r)))) return item
    const bare = withoutMark(item)
    return item.kind !== 'log' || seen.get(rowKey(item)) === fingerprint(bare) ? bare : item
  })
}

/** The books that were taken off the shelf, newest first. */
export function takenOff(f: ShelfFile): RemovedBook[] {
  const known = new Set(f.sources.map((s) => s.bookId))
  const title = (b: StoredBook) => titleKeys(b.title).full
  // A row of the log that was first read wrongly made way for the right book. Nobody took that one off.
  const madeWay = (b: StoredBook) => b.importId && !known.has(b.id) && f.books.some((o) => o !== b && known.has(o.id) && title(o) === title(b))
  return f.books.filter((b): b is StoredBook & RemovedBook => !!b.removedAt && !madeWay(b)).sort((a, b) => b.removedAt - a.removedAt)
}

/** Makes one change and says how it went. Returns the very same file when there was nothing to do. */
export function act<C extends Change>(file: ShelfFile | null, change: C): { file: ShelfFile | null; out: Outcome<C> } {
  const [next, out] = make(file, change)
  return { file: next, out: out as Outcome<C> }
}

function make(f: ShelfFile | null, c: Change): [ShelfFile | null, unknown?] {
  if (c.do === 'setUp') {
    // The other device may have got there first.
    if (f) return [f]
    const readers = c.readers.map((r, i) => ({ ...r, id: (i + 1) as ReaderId }))
    return [{ version: 1, rev: 0, name: c.name, libbyUrl: null, readers, cards: [], unmarked: [], skipped: [], books: [], readings: [], sources: [] }]
  }
  if (!f) return [f]
  const has = (id: string) => f.books.some((b) => b.id === id)
  const swap = (id: string, edit: (b: StoredBook) => StoredBook): [ShelfFile] =>
    has(id) ? [{ ...f, books: f.books.map((b) => (b.id === id ? edit(b) : b)) }] : [f]

  switch (c.do) {
    case 'rename':
      return [{ ...f, name: c.name }]
    case 'reader':
      return [{ ...f, readers: f.readers.map((r) => (r.id === c.reader.id ? c.reader : r)) }]
    case 'add':
      return addOne(f, c)
    case 'series':
      return addSeries(f, c)
    case 'edit': {
      const kept = EDITABLE.filter((k) => k in c.edit)
      const edit = Object.fromEntries(kept.map((k) => [k, (k === 'coverUrl' ? safeCoverUrl(c.edit.coverUrl) : c.edit[k]) ?? (k === 'authors' ? '' : null)]))
      return swap(c.id, (b) => ({ ...b, ...edit, title: c.edit.title?.trim() || b.title }))
    }
    case 'found':
      return swap(c.id, (b) => ({ ...(c.more ? fillIn(b, c.more) : b), lookedUpAt: c.at }))
    case 'countries':
      return [{ ...f, books: f.books.map((b) => (!b.country && c.of[b.id] ? { ...b, country: c.of[b.id] } : b)) }]
    case 'inSeries': {
      const said = (b: StoredBook, s?: InSeries[string]) =>
        !s || (b.series !== null && (b.series !== s.series || b.seriesNo)) ? b : { ...b, series: s.series, seriesNo: b.seriesNo ?? s.seriesNo }
      return [{ ...f, books: f.books.map((b) => said(b, c.of[b.id])) }]
    }
    case 'dress':
      return [{ ...f, books: f.books.map((b) => (c.ids.includes(b.id) ? { ...b, seriesSpine: c.spine } : b)) }]
    case 'genres':
      return [{ ...f, books: f.books.map((b) => (b.id in c.of && (c.chosen || b.genre === null) ? { ...b, genre: c.of[b.id] } : b)) }]
    case 'earlier': {
      const ids = readBefore(f, c.reader).filter((id) => c.ids.includes(id))
      if (!ids.length) return [f]
      return [{ ...f, readings: [...f.readings, ...ids.map((bookId): Reading => ({ ...BLANK_READING, bookId, readerId: c.reader, status: 'read' }))] }]
    }
    case 'card': {
      const known = f.cards.some((k) => k.id === c.card.id)
      return [{ ...f, cards: known ? f.cards.map((k) => (k.id === c.card.id ? c.card : k)) : [...f.cards, c.card] }]
    }
    case 'borrowed': {
      const book = f.books.find((b) => b.id === c.id)
      if (!book) return [f]
      const mark = markOf(c.id, c.card)
      const taken = !c.yes && (book.cards?.includes(c.card) || f.unmarked.includes(mark))
      const unmarked = f.unmarked.filter((m) => m !== mark)
      const [next] = swap(c.id, (b) => {
        if (c.yes) return tuckIn(b, [c.card])
        const cards = b.cards?.filter((k) => k !== c.card)
        return { ...b, cards: cards?.length ? cards : null }
      })
      return [{ ...next, unmarked: taken ? [...unmarked, mark] : unmarked }]
    }
    case 'remove':
      return swap(c.id, (b) => ({ ...b, removedAt: c.at }))
    case 'putBack':
      return swap(c.id, (b) => ({ ...b, removedAt: null }))
    case 'home': {
      const others = f.sources.filter((s) => !(s.kind === 'home' && s.bookId === c.id))
      return [{ ...f, sources: c.home && has(c.id) ? [...others, homeSource(c.id)] : others }]
    }
    case 'reading': {
      const others = f.readings.filter((r) => !(r.bookId === c.id && r.readerId === c.reader))
      const mark = markOf(c.id, c.reader)
      const taken = !c.fields && (others.length < f.readings.length || f.unmarked.includes(mark))
      const unmarked = f.unmarked.filter((m) => m !== mark)
      return [{
        ...f, unmarked: taken ? [...unmarked, mark] : unmarked,
        readings: c.fields && has(c.id) ? [...others, { ...BLANK_READING, ...c.fields, bookId: c.id, readerId: c.reader }] : others,
      }]
    }
    case 'import':
      return bringIn(f, c)
    case 'undoImport': {
      // One that was taken off meanwhile is remembered, or it would come back the next time.
      const gone = new Set(f.books.filter((b) => b.importId === c.id && !b.removedAt).map((b) => b.id))
      const cards = f.cards.filter((k) => k.importId !== c.id)
      if (!gone.size && cards.length === f.cards.length) return [f]
      return [{
        ...f, cards,
        books: f.books.filter((b) => !gone.has(b.id)),
        readings: f.readings.filter((r) => !gone.has(r.bookId)),
        sources: f.sources.filter((s) => !gone.has(s.bookId)),
        unmarked: f.unmarked.filter((m) => !gone.has(m.slice(0, m.lastIndexOf('/')))),
      }]
    }
  }
}

/** Says that these readers have read a book, that it's at home, and which card it was borrowed with. */
function mark(f: ShelfFile, id: string, { readBy, home, card }: Pick<WholeSeries, 'readBy' | 'home' | 'card'>): ShelfFile {
  const readings = [...f.readings]
  for (const reader of readBy) {
    const at = readings.findIndex((r) => r.bookId === id && r.readerId === reader)
    if (at < 0) readings.push({ ...BLANK_READING, bookId: id, readerId: reader, status: 'read' })
    else readings[at] = { ...readings[at], status: 'read' }
  }
  const atHome = f.sources.some((s) => s.kind === 'home' && s.bookId === id)
  const marked = [...readBy, ...(card ? [card] : [])].map((what) => markOf(id, what))
  return {
    ...f, readings, unmarked: f.unmarked.filter((m) => !marked.includes(m)),
    books: card ? f.books.map((b) => (b.id === id ? tuckIn(b, [card]) : b)) : f.books,
    sources: home && !atHome ? [...f.sources, homeSource(id)] : f.sources,
  }
}

function addSeries(f: ShelfFile, c: Extract<Change, { do: 'series' }>): [ShelfFile, { added: number; back: string[] }] {
  let next = f
  let added = 0
  const back: string[] = []
  c.add.forEach((book, n) => {
    const off = new Set(next.books.filter((b) => b.removedAt).map((b) => b.id))
    // Earlier books get later times, so the series keeps its order when sorted by newest.
    const [file, { id, already }] = addOne(next, { do: 'add', id: `${c.id}-${n}`, at: c.at - n, by: c.by, book: { ...book, series: c.name }, home: c.home, readBy: c.readBy, card: c.card }, c.id)
    next = file
    if (off.has(id)) back.push(id)
    else if (!already) added++
  })
  const have = new Map(c.have.map((h) => [h.id, h]))
  const books = next.books.map((b) => {
    const h = have.get(b.id)
    return h && c.name && (!b.series || sameSeries(b.series, c.name)) ? { ...b, series: b.series || c.name, seriesNo: b.seriesNo ?? h.seriesNo } : b
  })
  next = { ...next, books }
  for (const h of c.have) if (h.mark && books.some((b) => b.id === h.id)) next = mark(next, h.id, c)
  return [next, { added, back }]
}

function addOne(f: ShelfFile, c: Extract<Change, { do: 'add' }>, importId: string | null = null): [ShelfFile, { id: string; already: boolean }] {
  const [step] = planImport(forMatching(f.books), [], [{ ...c.book, kind: 'log', externalId: '', readers: [] }], [], () => c.id)
  const id = step.bookId
  const books =
    step.do === 'add'
      ? [...f.books, newBook(id, c.book, { addedAt: c.at, addedBy: c.by, importId })]
      : // Scanning a book you once took off the shelf puts it back.
        f.books.map((b) => (b.id === id ? { ...fillIn(b, c.book), removedAt: null } : b))
  return [mark({ ...f, books }, id, c), { id, already: step.do === 'update' }]
}

function bringIn(f: ShelfFile, c: Extract<Change, { do: 'import' }>): [ShelfFile, Counts] {
  let n = 0
  const steps = planFor(f, c.items, () => `${c.id}-${n++}`)
  const books = new Map(f.books.map((b) => [b.id, b]))
  const readings = new Map(f.readings.map((r) => [r.bookId + r.readerId, r]))
  const sources = new Map(f.sources.map((s) => [s.kind + '\n' + s.externalId, s]))
  const cards = [...f.cards]
  /** The card for a library, and a new one for a library that hasn't been here before. */
  const cardFor = (library: string) => {
    const card = cardOf(library, cards) ?? libraryCard(library, cards, c.id)
    if (!cards.includes(card)) cards.push(card)
    return card.id
  }
  const unmarked = new Set(f.unmarked)
  const count: Counts = { add: 0, update: 0, same: 0, leave: 0 }
  const counted = new Set<string>()

  steps.forEach(({ do: what, item, bookId, misread, onlyCards }, row) => {
    // A book can have a row for each reader. Count it once.
    if (!counted.has(bookId)) count[what]++
    counted.add(bookId)
    if (what === 'same' || what === 'leave') return
    // Earlier rows get later times, so a list keeps its own order when sorted by newest.
    if (what === 'add') books.set(bookId, newBook(bookId, item, { addedAt: c.at - row, addedBy: c.by, importId: c.id }))
    else books.set(bookId, (misread === bookId ? putRight : fromImport)(books.get(bookId)!, item))
    if (item.libraries?.length) books.set(bookId, tuckIn(books.get(bookId)!, item.libraries.map(cardFor).filter((card) => !unmarked.has(markOf(bookId, card)))))
    if (misread) {
      // The row it was read from before goes by another name now.
      for (const [key, s] of sources) if (s.kind === 'log' && s.bookId === misread) sources.delete(key)
      if (misread !== bookId) books.set(misread, { ...books.get(misread)!, removedAt: c.at })
    }
    sources.set(item.kind + '\n' + item.externalId, {
      kind: item.kind, externalId: item.externalId, bookId, url: item.url ?? null, format: item.format ?? null,
      current: item.current ?? true, dueOn: item.dueOn ?? null, seen: fingerprint(item),
    })
    // Amazon calls it a loan, so it isn't one you bought. Loans were once taken for bought books.
    if (item.kind === 'ku') sources.delete('kindle\n' + item.externalId)
    if (item.atHome) sources.set('home\n' + bookId, homeSource(bookId))
    for (const reader of onlyCards ? [] : item.readers) {
      if (item.unmark) unmarked.add(markOf(bookId, reader))
      const merged = item.status && mergeReading(readings.get(bookId + reader) ?? null, item)
      if (!merged) continue
      readings.set(bookId + reader, { ...merged, bookId, readerId: reader })
      unmarked.delete(markOf(bookId, reader))
    }
  })
  // The list has every Kindle Unlimited loan right now. Any other one we know about has gone back.
  const loans = c.kuNow && new Set(c.kuNow)
  const list = [...sources.values()].map((s) => (loans && s.kind === 'ku' ? { ...s, current: loans.has(s.externalId) } : s))
  const taken = new Set(c.items.map(rowKey))
  const skipped = [...new Set([...f.skipped, ...(c.skipped ?? [])])].filter((key) => !taken.has(key))
  return [{ ...f, libbyUrl: c.libbyUrl ?? f.libbyUrl, cards, unmarked: [...unmarked], skipped, books: [...books.values()], readings: [...readings.values()], sources: list }, count]
}
