import { plain, ShelfIndex, splitSeries, titleKeys } from '../../shared/match.ts'
import type { Book, FoundBook } from '../../shared/types.ts'
import { ask, firstAuthor, spellings } from './authors.ts'
import { DOC_FIELDS, fromDoc, getJson, NO_ANSWER, OL, type OlDoc } from './lookup.ts'

export interface SeriesBook extends FoundBook {
  /** One of the books of the series itself: not a story in between, and out by now. */
  main: boolean
}
export interface Series {
  name: string
  /** In reading order. */
  books: SeriesBook[]
}
interface Listed {
  name: string
  books: FoundBook[]
}
export interface SeriesAnswer {
  /** The series this book is in, likeliest first. Red Rising is in a saga and also in a trilogy. */
  series: Series[]
  /** Everything else we know by its author, for when a series is missing or not all there. */
  others: FoundBook[]
}
/** What it takes to look up a series. */
export type Member = Pick<FoundBook, 'title' | 'authors' | 'series'>

export interface OlSeriesDoc extends OlDoc {
  series_key?: string[]
  series_name?: string[]
  series_position?: string[]
  language?: string[]
}
export type WikiPart = Partial<Record<'s' | 'series' | 'part' | 'title' | 'no' | 'year', { value: string }>>

const FIELDS = `${DOC_FIELDS},series_key,series_name,series_position,language`
/** Several books bound as one, or one book cut into several. */
const NOT_ONE_BOOK =
  /\s\/\s|\b(box(ed)? ?set|omnibus|collection|books set|complete (series|novels|trilogy|works)|\d+ books?|books? \d+ ?(-|–|to|&|and) ?\d+)\b|\(series\)|\bpart (one|two|three|\d+)\b|\bsampler\b|^untitled\b|\bseries \d+ ?- ?\d+/i
const oneBook = (b: { title: string }) => !!b.title && !NOT_ONE_BOOK.test(b.title)

const quoted = (s: string) => `"${s.replace(/["\\]/g, ' ').trim()}"`
const search = (q: string, limit: number) =>
  getJson<{ docs: OlSeriesDoc[] }>(`${OL}/search.json?q=${encodeURIComponent(q)}&limit=${limit}&sort=editions&fields=${FIELDS}`)

/** Every book by someone that is part of a series, and where it comes in it. */
export const partsQuestion = (author: string) => `SELECT ?s ?series ?part ?title ?no (MIN(YEAR(?day)) AS ?year) WHERE {
  hint:Query hint:optimizer "None" .
  VALUES ?name { ${spellings(author).flatMap((n) => ['en', 'mul'].map((l) => `${JSON.stringify(n)}@${l}`)).join(' ')} }
  VALUES ?is { rdfs:label skos:altLabel }
  ?who ?is ?name . ?part wdt:P50 ?who ; p:P179 ?in . ?in ps:P179 ?s .
  OPTIONAL { ?in pq:P1545 ?no }
  OPTIONAL { ?part wdt:P577 ?day }
  ?s rdfs:label ?series . FILTER(LANG(?series) IN ("en", "mul"))
  ?part rdfs:label ?title . FILTER(LANG(?title) IN ("en", "mul"))
  FILTER NOT EXISTS { ?smaller wdt:P179 ?part }
} GROUP BY ?s ?series ?part ?title ?no LIMIT 1500`

/** "2" and "2.5" are places in a series. "1-4" is a boxed set. */
const place = (no?: string | null): string | null => no?.trim().match(/^\d{1,3}(\.\d+)?$/)?.[0].replace(/^0+(?=\d)/, '') ?? null
const seriesKey = (name: string) => plain(name).replace(/^(the|a|an) /, '').replace(/ (series|saga|trilogy|cycle|duology|duet)$/, '')
export const sameSeries = (a?: string | null, b?: string | null) => !!a && !!b && seriesKey(a) === seriesKey(b)
/** "Mistborn: The Final Empire" and "The Dark Tower II: The Drawing of the Three" have shorter names, once you know the series. */
const withoutSeries = (title: string, series: string) => {
  const [first, ...rest] = title.split(/:\s+/)
  return rest.length && (sameSeries(first, series) || sameSeries(first.replace(/,? (book )?([ivx]+|\d+)$/i, ''), series)) ? rest.join(': ') : title
}
/** "The Sorcerer's Stone" and "The Philosopher's Stone", with all the words around them the same. */
const alike = (a: string, b: string) => {
  const [x, y] = [a, b].map((t) => new Set(plain(t).split(' ')))
  return [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size) >= 0.75
}

const indexOf = (books: { title: string; authors: string }[]) => new ShelfIndex(books.map((b, i) => ({ id: String(i), title: b.title, authors: b.authors, isbn: null })))
const asBook = (d: OlSeriesDoc): FoundBook => ({ ...fromDoc(d), series: null, seriesNo: null })
const inOrder = (a: FoundBook, b: FoundBook) =>
  (a.seriesNo ? Number(a.seriesNo) : 1e6) - (b.seriesNo ? Number(b.seriesNo) : 1e6) || (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title)

/** Adds what one list knows to another. The same book is known by its title, or else by its place in the series. */
function blend(best: FoundBook[], more: FoundBook[], byPlace = true): FoundBook[] {
  const out = [...best]
  const index = indexOf(best)
  const titled = new Set(more.map((m) => index.find(m)))
  for (const m of more) {
    const at = Number(index.find(m) ?? (byPlace && m.seriesNo ? best.findIndex((b, i) => b.seriesNo === m.seriesNo && !titled.has(String(i))) : -1))
    const b = out[at]
    if (!b) out.push(m)
    else {
      out[at] = {
        ...b, authors: b.authors || m.authors, seriesNo: b.seriesNo ?? m.seriesNo, year: b.year ?? m.year, pages: b.pages ?? m.pages,
        genre: b.genre ?? m.genre, coverUrl: b.coverUrl ?? m.coverUrl,
      }
    }
  }
  return out
}

/** The same book can be listed twice, for instance once for each way of writing it. */
function once(books: FoundBook[]): FoundBook[] {
  const out = new Map<string, FoundBook>()
  for (const b of books) {
    const key = titleKeys(b.title).full
    const same = out.get(key)
    const years = [same?.year, b.year].filter((y) => typeof y === 'number')
    out.set(key, same ? { ...same, seriesNo: same.seriesNo ?? b.seriesNo, year: years.length ? Math.min(...years) : null } : b)
  }
  return [...out.values()]
}

/** A series that nobody has written down, but that the titles give away: "He Who Fights with Monsters 9". */
function fromTitles(book: Member, others: FoundBook[]): Listed[] {
  const base = splitSeries(book.title).title.split(/\s*:\s+/)[0]
  for (const name of [book.series, base]) {
    if (!name) continue
    const books = others.flatMap((b) => {
      if (b.seriesNo && sameSeries(b.series, name)) return [b]
      const title = plain(b.title)
      if (!title.startsWith(plain(name))) return []
      const rest = title.slice(plain(name).length)
      const no = rest ? place(rest.replace(/^ (book |volume |vol )?/, '')) : '1'
      return no ? [{ ...b, seriesNo: no }] : []
    })
    if (books.length > 1) return [{ name, books }]
  }
  return []
}

/** In order, and with the books of the series itself told apart from everything around them. */
function lay(books: FoundBook[]): SeriesBook[] {
  const thisYear = new Date().getFullYear()
  const numbered = books.some((b) => b.seriesNo)
  const taken = new Set<string>()
  return [...books].sort(inOrder).map((b) => {
    const out = !!b.year && b.year <= thisYear
    // When two share a number, the first to come out is the book and the other is something about it.
    const main = out && (!numbered || (/^[1-9]\d*$/.test(b.seriesNo ?? '') && !taken.has(b.seriesNo!)))
    if (main && b.seriesNo) taken.add(b.seriesNo)
    return { ...b, main }
  })
}

/** Puts together what Wikidata and Open Library say about the series a book is in. `alias` is another title it goes by. */
export function sortOut(
  book: Member,
  wiki: WikiPart[],
  shelves: { name: string; docs: { doc: OlSeriesDoc; no?: string }[] }[],
  byAuthor: OlSeriesDoc[],
  alias = book.title,
): SeriesAnswer {
  const author = firstAuthor(book.authors)
  const called = indexOf([book, { title: alias, authors: book.authors }])

  const fromWiki = new Map<string, Listed>()
  for (const r of wiki) {
    if (!r.s || !r.series || !r.title || !oneBook({ title: r.title.value })) continue
    const s = fromWiki.get(r.s.value) ?? { name: r.series.value, books: [] }
    fromWiki.set(r.s.value, s)
    s.books.push({ title: withoutSeries(r.title.value, s.name), authors: author, seriesNo: place(r.no?.value), year: Number(r.year?.value) || null })
  }
  const all: Listed[] = []
  for (const s of [...fromWiki.values()].map((w) => ({ ...w, books: once(w.books) })).sort((a, b) => b.books.length - a.books.length)) {
    // A trilogy that a saga of the same name begins with is no choice worth asking about.
    const whole = all.find((a) => sameSeries(a.name, s.name) && s.books.every((b) => indexOf(a.books).find(b)))
    if (whole) whole.books = blend(whole.books, s.books, false)
    else all.push(s)
  }
  for (const { name, docs } of shelves) {
    const books = once(
      docs.filter(({ doc, no }) => oneBook(doc) && (!no || place(no))).map(({ doc, no }) => ({ ...asBook(doc), title: withoutSeries(doc.title, name), seriesNo: place(no) })),
    )
    // It can go by another name there, so having the same books counts too.
    const twin =
      all.find((a) => sameSeries(a.name, name)) ??
      all.find((a) => books.length > 1 && a.books.length <= books.length + 3 && books.every((b) => indexOf(a.books).find(b)))
    // Wikidata's titles and dates are tidier. Open Library has the covers.
    if (twin) twin.books = blend(twin.books, books)
    else all.push({ name, books })
  }

  const others = once(byAuthor.filter((d) => oneBook(d) && (!d.language || d.language.includes('eng'))).map((d) => ({ ...asBook(d), ...splitSeries(d.title) })))
  const mine = all.filter((s) => s.books.length > 1 && (s.books.some((b) => called.find(b)) || sameSeries(s.name, book.series)))
  const known = byAuthor.filter(oneBook).map(asBook)
  const numbered = (s: Listed) => s.books.filter((b) => b.seriesNo).length
  const series = (mine.length ? mine : fromTitles(book, others))
    // A film and its soundtrack can be a series too.
    .filter((s, _, list) => numbered(s) || !list.some(numbered))
    .map((s): Series => {
      const name = s.name.replace(/\s+series$/i, '')
      const books = lay(s.books)
      // Covers and dates come from the author's other books, but not the books themselves.
      return { name, books: blend(books, known, false).slice(0, books.length).map((b, i) => ({ ...b, series: name, main: books[i].main })) }
    })
    .sort((a, b) => Number(sameSeries(b.name, book.series)) - Number(sameSeries(a.name, book.series)) || numbered(b) - numbered(a))
  return { series, others }
}

/** Which books of a series are on the shelf already, by the place in the list. */
export function onShelf(list: FoundBook[], name: string | null, shelf: Pick<Book, 'id' | 'title' | 'authors' | 'isbn' | 'series' | 'seriesNo'>[]): (string | null)[] {
  const index = new ShelfIndex(shelf)
  if (name) {
    for (const b of shelf) {
      const title = withoutSeries(b.title, name)
      if (title !== b.title) index.add({ ...b, title })
    }
  }
  const found = list.map((b) => index.find({ title: b.title, authors: b.authors }))
  // One edition can have another title, but it still has the same place in the series.
  const left = shelf.filter((b) => name && place(b.seriesNo) && sameSeries(b.series, name) && !found.includes(b.id))
  return list.map((b, i) => found[i] ?? left.find((s) => b.seriesNo && place(s.seriesNo) === b.seriesNo)?.id ?? null)
}

const kept = new Map<string, Promise<SeriesAnswer>>()

/** Looks up the series a book is in. Throws when nobody answers, which is not the same as not knowing. */
export function findSeries(book: Member): Promise<SeriesAnswer> {
  const key = [book.title, book.authors, book.series].join('\n')
  const asked = kept.get(key) ?? look(book)
  kept.set(key, asked)
  asked.catch(() => kept.delete(key))
  return asked
}

async function look(book: Member): Promise<SeriesAnswer> {
  const author = firstAuthor(book.authors)
  const title = splitSeries(book.title).title.split(/\s*[:(]/)[0]
  const by = author && `author:(${spellings(author).map(quoted).join(' OR ')})`
  const [wiki, byAuthor, byTitle] = await Promise.all([
    author ? ask<WikiPart>(partsQuestion(author)) : [],
    author ? search(by, 100) : null,
    search(`title:${quoted(title)} ${by}`.trim(), 10),
  ])
  if (byAuthor === undefined && byTitle === undefined && wiki === undefined) throw new Error(NO_ANSWER)
  const hits = (byTitle?.docs ?? []).filter(oneBook)
  const docs = [...hits, ...(byAuthor?.docs ?? [])]
  const index = indexOf([book])
  // The Sorcerer's Stone is filed under the Philosopher's Stone. Open Library finds a book by all its names.
  const alias = hits[0] && alike(hits[0].title, title) ? hits[0] : undefined
  const keys = new Map<string, string>()
  for (const d of docs) {
    const mine = d === alias || !!index.find(asBook(d))
    d.series_key?.forEach((k, i) => (mine || sameSeries(d.series_name?.[i], book.series)) && keys.set(k, d.series_name?.[i] || title))
  }
  const shelves = await Promise.all(
    [...keys].slice(0, 4).map(async ([k, name]) => {
      const found = await search(`series_key:${k}`, 100)
      return { name, docs: (found?.docs ?? []).map((doc) => ({ doc, no: doc.series_position?.[doc.series_key?.indexOf(k) ?? -1] })) }
    }),
  )
  return sortOut(book, wiki ?? [], shelves, byAuthor?.docs ?? [], alias?.title)
}
