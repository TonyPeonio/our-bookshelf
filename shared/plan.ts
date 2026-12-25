import { hash, ShelfIndex, titleKeys, type Matchable } from './match.ts'
import type { ImportItem, Reading, ReadingFields, Status } from './types.ts'

export interface ShelfBook extends Matchable {
  removed?: boolean
}

export interface KnownSource {
  kind: string
  externalId: string
  bookId: string
  seen: string | null
}

export interface Step {
  /**
   * add: a new book. update: a book you have, with news. same: nothing changed since last time.
   * leave: you took this book off the shelf, so an import doesn't bring it back.
   */
  do: 'add' | 'update' | 'same' | 'leave'
  item: ImportItem
  bookId: string
  /** The same row of the log, on the shelf under the wrong author's name. */
  misread?: string
  /** Everything but the library was known already, so what each of you made of the book is left alone. */
  onlyCards?: boolean
}

/** Everything the import says about a row, so an untouched row can be skipped next time. */
export function fingerprint(i: ImportItem): string {
  return hash(
    JSON.stringify([
      i.title, i.authors, i.series ?? '', i.seriesNo ?? '', i.isbn ?? '', i.pages ?? '', i.format ?? '', i.readers,
      i.status ?? '', i.startedOn ?? '', i.finishedOn ?? '', i.rating ?? '', i.note ?? '', i.current ?? true,
      i.dueOn ?? '', i.atHome ?? false, ...(i.country ? [i.country] : []),
      ...(i.times ? ['x' + i.times] : []),
      ...(i.libraries?.length ? ['at', ...i.libraries] : []),
    ]),
  ).toString(36)
}

/** Decides what an import will do. The preview and the server both use this, so they agree. */
export function planImport(
  books: ShelfBook[],
  sources: KnownSource[],
  items: ImportItem[],
  readings: Reading[],
  newId: () => string = () => crypto.randomUUID(),
): Step[] {
  const removed = new Set(books.filter((b) => b.removed).map((b) => b.id))
  // Books still on the shelf are indexed first, so they win over a removed copy of the same book.
  const index = new ShelfIndex([...books].sort((a, b) => Number(!!a.removed) - Number(!!b.removed)))
  const known = new Map(sources.map((s) => [s.kind + '\n' + s.externalId, s]))
  const misread = misreadBooks(books, sources, readings)
  return items.map((item) => {
    const source = known.get(item.kind + '\n' + item.externalId)
    // Amazon has one number for a book, whether it was borrowed or bought.
    const twin = item.kind === 'ku' || item.kind === 'kindle' ? known.get((item.kind === 'ku' ? 'kindle' : 'ku') + '\n' + item.externalId) : undefined
    const found = source?.bookId ?? twin?.bookId ?? index.find(item)
    const wrong = source ? undefined : misread(item)
    const bookId = found ?? wrong
    if (bookId && wrong && wrong !== found && !removed.has(bookId)) {
      index.add({ id: bookId, title: item.title, authors: item.authors, isbn: null })
      return { do: 'update', item, bookId, misread: wrong }
    }
    if (!bookId) {
      const id = newId()
      index.add({ id, title: item.title, authors: item.authors, isbn: item.isbn ?? null })
      return { do: 'add', item, bookId: id }
    }
    if (removed.has(bookId)) return { do: 'leave', item, bookId }
    if (source && source.seen === fingerprint(item)) return { do: 'same', item, bookId }
    const onlyCards = !!source && !!item.libraries?.length && source.seen === fingerprint({ ...item, libraries: [] })
    return { do: 'update', item, bookId, ...(onlyCards && { onlyCards }) }
  })
}

/**
 * Finds books that came from a log when its columns were taken for something else, so their author is wrong.
 * They have the same title, read by the same person on the very same days.
 */
function misreadBooks(books: ShelfBook[], sources: KnownSource[], readings: Reading[]): (i: ImportItem) => string | undefined {
  const key = (title: string, reader: number, r: { startedOn?: string | null; finishedOn?: string | null }) =>
    r.startedOn || r.finishedOn ? [titleKeys(title).full, reader, r.startedOn ?? '', r.finishedOn ?? ''].join('\n') : ''
  const logged = new Set(sources.filter((s) => s.kind === 'log').map((s) => s.bookId))
  const titles = new Map(books.filter((b) => !b.removed && logged.has(b.id)).map((b) => [b.id, b.title]))
  const days = new Map(readings.flatMap((r) => (titles.has(r.bookId) ? [[key(titles.get(r.bookId)!, r.readerId, r), r.bookId]] : [])))
  days.delete('')
  return (i) => (i.kind === 'log' ? i.readers.map((r) => days.get(key(i.title, r, i))).find(Boolean) : undefined)
}

const RANK: Record<Status, number> = { want: 1, stopped: 2, reading: 2, read: 3 }

/**
 * Folds an imported row into what a reader already has.
 * A book log is edited by hand, so a changed row wins. Libby and Kindle only ever add to the story, and a book
 * you set aside stays set aside when the loan goes back.
 */
export function mergeReading(old: ReadingFields | null, item: ImportItem): ReadingFields | null {
  if (!item.status) return old
  const fresh: ReadingFields = {
    status: item.status,
    startedOn: item.startedOn ?? null,
    finishedOn: item.finishedOn ?? null,
    rating: item.rating ?? null,
    note: item.note ?? null,
    times: item.times ?? null,
  }
  if (!old) return fresh
  const logWins = item.kind === 'log'
  const pick = <T,>(a: T | null, b: T | null) => (logWins ? (b ?? a) : (a ?? b))
  return {
    status: logWins || (old.status !== 'stopped' && RANK[item.status] > RANK[old.status]) ? item.status : old.status,
    startedOn: pick(old.startedOn, fresh.startedOn),
    finishedOn: pick(old.finishedOn, fresh.finishedOn),
    rating: pick(old.rating, fresh.rating),
    note: pick(old.note, fresh.note),
    // Nobody unreads a book, and a list may not know about every time.
    times: Math.max(old.times ?? 0, fresh.times ?? 0) || null,
  }
}
