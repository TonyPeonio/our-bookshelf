import { toIsbn13 } from './isbn.ts'
import { volumeOf } from './titles.ts'

export const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’`]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** "The Way of Kings (The Stormlight Archive, #1)" becomes a title, a series and a number. */
export function splitSeries(raw: string): { title: string; series: string | null; seriesNo: string | null } {
  const title = raw.replace(/\s+/g, ' ').trim()
  const m = title.match(
    /^(.+?)\s*[([]([^()[\]]+?),?\s*(?:#|\bbook\s+|\bbk\.?\s*|\bvol(?:ume|\.)?\s*)(\d+(?:\.\d+)?)[^()[\]]*[)\]]$/i,
  )
  if (!m) return { title, series: null, seriesNo: null }
  return { title: m[1].trim(), series: m[2].replace(/\s+series$/i, '').trim(), seriesNo: m[3] }
}

const titleKey = (title: string) =>
  plain(title.replace(/,\s*(the|a|an)$/i, '')).replace(/^(the|a|an) /, '')

/** Two keys: the whole title, and the part before a subtitle. */
export function titleKeys(raw: string): { full: string; base: string } {
  const { title } = splitSeries(raw)
  // "Educated (Hardcover)" and "Educated [Kindle]" are still Educated.
  const bare = title.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '') || title
  const full = titleKey(bare)
  const base = titleKey(bare.split(/\s*[:;]\s+|\s+[-–—]\s+/)[0]) || full
  return { full, base }
}

/**
 * Surname of the first author, however the name was written.
 * "Le Guin, Ursula K.", "Ursula K. Le Guin" and "Ursula Le Guin, Someone Else" all give "guin".
 */
export function authorKey(raw: string): string {
  const first = raw.split(/\s*(?:[,;|/]|&|\band\b|\bwith\b)\s*/i).find(Boolean) ?? ''
  return plain(first.replace(SUFFIX, '')).split(' ').at(-1) ?? ''
}
const SUFFIX = /[\s,]+(?:jr|sr|ii|iii|iv)\.?$/i

/** The name to stamp on a spine and to shelve by: "Le Guin", "du Maurier", "Vonnegut". */
export function surname(authors: string): string {
  const first = authors.split(/\s*[,;&]\s*/)[0].trim().replace(SUFFIX, '')
  return first.match(/(?:(?<=\s)(?:le|la|de|du|des|di|da|del|della|dos|van|von|der|den|ter|ten)\s+)*\S+$/i)?.[0] ?? ''
}

/** One key for one person, however the first names are written: "J.K. Rowling", "JK Rowling" and "J. K. Rowling". */
export function personKey(authors: string): string {
  const words = plain((authors.split(/\s*[,;&]\s*/)[0] ?? '').replace(SUFFIX, '')).split(' ')
  const last = words.pop()!
  const name = words.findIndex((w) => w.length > 1)
  return `${last} ${name === 0 ? words[0] : words.slice(0, name < 0 ? undefined : name).join('')}`.trim()
}
/** Everyone who wrote it. */
export const peopleKeys = (authors: string): string[] => authors.split(/\s*[,;&]\s*|\s+and\s+/i).filter(Boolean).map(personKey)

/** "The Stormlight Archive" and "Stormlight Archive Series" are one series. */
export const seriesKey = (name: string) => plain(name).replace(/^(the|a|an) /, '').replace(/ (series|saga|trilogy|cycle|duology|duet)$/, '')
export const sameSeries = (a?: string | null, b?: string | null) => !!a && !!b && seriesKey(a) === seriesKey(b)

export interface Matchable {
  id: string
  title: string
  authors: string
  isbn: string | null
  series?: string | null
  seriesNo?: string | null
}

interface Entry {
  id: string
  author: string
  hasSubtitle: boolean
  /** Set when the number is all that tells it from the other books of its series. */
  volume: string | null
}
const apart = (a: string | null, b: string | null) => !!a && !!b && a !== b && Number(a) !== Number(b)

/** Finds the book on the shelf that a scanned or imported book already is. */
export class ShelfIndex {
  private byIsbn = new Map<string, string>()
  private byFull = new Map<string, Entry[]>()
  private byBase = new Map<string, Entry[]>()

  constructor(books: Iterable<Matchable> = []) {
    for (const b of books) this.add(b)
  }

  add(b: Matchable) {
    const isbn = toIsbn13(b.isbn)
    if (isbn && !this.byIsbn.has(isbn)) this.byIsbn.set(isbn, b.id)
    const { full, base } = titleKeys(b.title)
    if (!full) return
    const entry = { id: b.id, author: authorKey(b.authors), hasSubtitle: full !== base, volume: volumeOf(b.title, b.series, b.seriesNo) }
    push(this.byFull, full, entry)
    push(this.byBase, base, entry)
  }

  find(b: { title: string; authors: string; isbn?: string | null; series?: string | null; seriesNo?: string | null }): string | null {
    const isbn = toIsbn13(b.isbn)
    if (isbn && this.byIsbn.has(isbn)) return this.byIsbn.get(isbn)!
    const { full, base } = titleKeys(b.title)
    if (!full) return null
    const author = authorKey(b.authors)
    // "Ember Falls (Book 2)" is not "Ember Falls (Book 1)".
    const volume = volumeOf(b.title, b.series, b.seriesNo)
    const couldBe = (e: Entry) => !apart(e.volume, volume)
    const exact = (this.byFull.get(full) ?? []).filter(couldBe)
    const hit = exact.find((e) => e.author === author)
    if (hit) return hit.id
    // A missing author still matches, but only when there is no doubt which book it is.
    if (exact.length === 1 && (!author || !exact[0].author)) return exact[0].id
    if (!author) return null
    // "Educated" is "Educated: A Memoir", but "Star Wars: Thrawn" is not "Star Wars: Dark Force Rising",
    // so one of the two has to have no subtitle at all.
    const loose = (this.byBase.get(base) ?? []).filter((e) => e.author === author && couldBe(e))
    if (full === base) return loose.length === 1 ? loose[0].id : null
    return loose.find((e) => !e.hasSubtitle)?.id ?? null
  }
}

function push<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/** Small stable hash (cyrb53), used for row fingerprints and per-book variety. */
export function hash(s: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}
