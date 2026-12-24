import type { ReaderId } from '../../shared/types.ts'
import type { BookView } from '../store.ts'

/** Whose books to look at: everyone's, or one reader's. */
export type Whose = 'all' | '1' | '2'
const reading = (who: Whose): ReaderId[] => (who === 'all' ? [1, 2] : [Number(who) as ReaderId])
export const whoseBooks = (books: BookView[], who: Whose) => (who === 'all' ? books : books.filter((b) => b.by[Number(who) as ReaderId]?.status === 'read'))

export interface Entry {
  book: BookView
  /** Who finished it then. */
  by: ReaderId[]
  /** 2024, 2024-03 or 2024-03-18. */
  day: string
}
export interface Row {
  key: string
  label: string
  entries: Entry[]
}
export interface Chapter {
  key: string
  label: string
  count: number
  rows: Row[]
}
export interface Bar {
  key: string
  label: string
  count: number
  /** Written underneath, where a year or a century begins. */
  tick?: string
}
export interface Times {
  chapters: Chapter[]
  bars: Bar[]
  /** Books that belong here, but nobody knows where. */
  undated: BookView[]
  count: number
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1]
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)

function group<T>(list: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const t of list) out.set(key(t), [...(out.get(key(t)) ?? []), t])
  return out
}
/** A book you both finished is still one book. */
const different = (list: Entry[]) => new Set(list.map((e) => e.book.id)).size
const newestFirst = (a: { key: string }, b: { key: string }) => b.key.localeCompare(a.key)

/** The books in the order they were finished, newest first. A book you finished in different months is there twice. */
export function whenRead(books: BookView[], who: Whose): Times {
  const entries: Entry[] = []
  const undated: BookView[] = []
  for (const book of books) {
    const done = reading(who).flatMap((id) => (book.by[id]?.status === 'read' ? [{ id, day: book.by[id]!.finishedOn }] : []))
    if (!done.length) continue
    const dated = group(done.filter((d) => d.day), (d) => d.day!.slice(0, 7))
    if (!dated.size) undated.push(book)
    for (const same of dated.values()) entries.push({ book, by: same.map((d) => d.id), day: same.map((d) => d.day!).sort().at(-1)! })
  }
  entries.sort((a, b) => b.day.localeCompare(a.day))
  const chapters = [...group(entries, (e) => e.day.slice(0, 4))]
    .map(([year, list]) => ({
      key: year, label: year, count: different(list),
      rows: [...group(list, (e) => e.day.slice(0, 7))].map(([key, inMonth]) => ({ key, label: key.length > 4 ? monthName(key) : 'Some time', entries: inMonth })).sort(newestFirst),
    }))
    .sort(newestFirst)
  const months = entries.map((e) => e.day.slice(0, 7)).filter((m) => m.length > 4)
  const at = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1
  const counts = group(months, (m) => m)
  const bars = months.length
    ? range(at(months.at(-1)!), at(months[0])).map((n, i) => {
        const key = `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`
        return { key, label: `${monthName(key)} ${key.slice(0, 4)}`, count: counts.get(key)?.length ?? 0, tick: i === 0 || n % 12 === 0 ? key.slice(0, 4) : undefined }
      })
    : []
  return { chapters, bars, undated, count: different(entries) }
}

const ending = (n: number) => (n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'))

/** The books by when they were first published, newest first. */
export function whenWritten(books: BookView[], who: Whose): Times {
  const mine = whoseBooks(books, who)
  const dated = mine.filter((b) => b.year && b.year > 0)
  const decade = (year: number) => String(Math.floor(year / 10) * 10).padStart(4, '0')
  const entries = dated
    .map((book): Entry => ({ book, by: reading(who).filter((id) => book.by[id]?.status === 'read'), day: String(book.year).padStart(4, '0') }))
    .sort((a, b) => b.day.localeCompare(a.day) || a.book.title.localeCompare(b.book.title))
  const chapters = [...group(entries, (e) => e.day.slice(0, 2))]
    .map(([key, list]) => {
      const century = Number(key) + 1
      return {
        key, label: `${century}${ending(century)} century`, count: list.length,
        rows: [...group(list, (e) => decade(Number(e.day)))].map(([k, inDecade]) => ({ key: k, label: `${Number(k)}s`, entries: inDecade })).sort(newestFirst),
      }
    })
    .sort(newestFirst)
  const counts = group(entries, (e) => decade(Number(e.day)))
  const decades = [...counts.keys()].map((k) => Number(k) / 10).sort((a, b) => a - b)
  const bars = decades.length
    ? range(decades[0], decades.at(-1)!).map((n, i, all) => {
        const key = decade(n * 10)
        // Every fifty years is enough to find your way.
        return { key, label: `The ${n * 10}s`, count: counts.get(key)?.length ?? 0, tick: all.length < 8 || i === 0 || n % 5 === 0 ? String(n * 10) : undefined }
      })
    : []
  return { chapters, bars, undated: mine.filter((b) => !b.year || b.year <= 0), count: entries.length }
}
