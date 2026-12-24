import { groupBy } from '../../shared/lists.ts'
import { peopleKeys, personKey, plain, seriesKey, surname } from '../../shared/match.ts'
import type { Book } from '../../shared/types.ts'

/* Keeps an author's books together on the shelf, and the books of a series in order. */

/** "Book 2" comes before "Book 10". */
export const inOrder = new Intl.Collator('en', { numeric: true }).compare

export interface Place {
  /** Who it stands with. Empty when nobody knows who wrote it. */
  author: string
  /** The name they are filed under. */
  filed: string
  /** Which series it is in. Empty for a book on its own. */
  series: string
  no: number
}
type Shelved = Pick<Book, 'id' | 'title' | 'authors' | 'series' | 'seriesNo' | 'year'>

const LAST = 1e6
/** "3", "#3", "Book 3" and "3 of 5" are all the third, and "2.5" comes after the second. */
export const volume = (no: string | null): string | null => no?.match(/\d+(\.\d+)?/)?.[0].replace(/^0+(?=\d)/, '') ?? null
const number = (no: string | null) => Number(volume(no) ?? LAST)

/**
 * Two authors can each have a series called "Twisted". It is one series only if they wrote some of it together,
 * or if they took turns, so that no number is there twice.
 */
function oneSeries(a: Shelved[], b: Shelved[]): boolean {
  const names = new Set(a.flatMap((x) => peopleKeys(x.authors)))
  if (b.some((x) => !x.authors || peopleKeys(x.authors).some((n) => names.has(n)))) return true
  const taken = new Set(a.map((x) => number(x.seriesNo)))
  return !taken.has(LAST) && b.every((x) => number(x.seriesNo) !== LAST && !taken.has(number(x.seriesNo)))
}

/** Where each book belongs, by its id. A series stays in one piece, with whoever wrote most of it. */
export function places(books: Shelved[]): Map<string, Place> {
  const out = new Map<string, Place>()
  const put = (b: Shelved, lead: Shelved, series: string) =>
    out.set(b.id, { author: personKey(lead.authors), filed: plain(surname(lead.authors)), series, no: number(b.seriesNo) })
  for (const b of books) if (!b.series) put(b, b, '')
  for (const [key, list] of groupBy(books.filter((b) => b.series), (b) => seriesKey(b.series!))) {
    const whole: Shelved[][] = []
    for (const own of [...groupBy(list, (b) => personKey(b.authors)).values()].sort((a, b) => b.length - a.length)) {
      const same = whole.find((w) => oneSeries(w, own))
      if (same) same.push(...own)
      else whole.push([...own])
    }
    // The first ones in are by whoever wrote the most.
    for (const [lead, ...rest] of whole) for (const b of [lead, ...rest]) put(b, lead, `${key}\n${personKey(lead.authors)}`)
  }
  return out
}

/** By number. Books without one go by the year they came out, which is how most series are read when nobody knows that they are one. */
const within = (a: Shelved, b: Shelved, x: Place, y: Place) =>
  (x.series ? x.no - y.no : 0) || (a.year ?? LAST) - (b.year ?? LAST) || inOrder(sortTitle(a.title), sortTitle(b.title))
export const sortTitle = (t: string) => plain(t).replace(/^(the|a|an) /, '')

/** By author, then by series. */
export const byAuthor = (at: Map<string, Place>) => (a: Shelved, b: Shelved) => {
  const [x, y] = [at.get(a.id)!, at.get(b.id)!]
  return inOrder(x.filed, y.filed) || inOrder(x.author, y.author) || inOrder(x.series, y.series) || within(a, b, x, y)
}
export const authorsTogether = <T extends Shelved>(books: T[]): T[] => [...books].sort(byAuthor(places(books)))

/** Newest first, except that a new book brings the rest of its series and its author's other books along. */
export function newestTogether<T extends Shelved & Pick<Book, 'addedAt'>>(books: T[]): T[] {
  const at = places(books)
  const author = (b: T) => at.get(b.id)!.author || b.id
  const part = (b: T) => at.get(b.id)!.series || author(b)
  const latest = new Map<string, number>()
  for (const b of books) for (const k of ['a' + author(b), 's' + part(b)]) latest.set(k, Math.max(latest.get(k) ?? 0, b.addedAt))
  const newer = (a: string, b: string) => latest.get(b)! - latest.get(a)! || inOrder(a, b)
  return [...books].sort((a, b) => newer('a' + author(a), 'a' + author(b)) || newer('s' + part(a), 's' + part(b)) || within(a, b, at.get(a.id)!, at.get(b.id)!))
}
