import { groupBy, mostCommon } from '../../shared/lists.ts'
import { authorKey, personKey, plain, sameSeries, seriesKey, ShelfIndex, splitSeries, titleKeys } from '../../shared/match.ts'
import { perhapsSeries, readSeries, readTitle, type Told } from '../../shared/titles.ts'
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
interface Listed<B = FoundBook> {
  name: string
  books: B[]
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
export type WikiPart = Partial<Record<'name' | 's' | 'series' | 'part' | 'title' | 'no' | 'year', { value: string }>>

const FIELDS = `${DOC_FIELDS},series_key,series_name,series_position,language`
/** Several books bound as one, or one book cut into several. */
const NOT_ONE_BOOK =
  /\s\/\s|\b(box(ed)? ?set|omnibus|collection|books set|complete (series|novels|trilogy|works)|\d+ books?|books? \d+ ?(-|–|to|&|and) ?\d+)\b|\(series\)|\bpart (one|two|three|\d+)\b|\bsampler\b|^untitled\b|\bseries \d+ ?- ?\d+/i
const oneBook = (b: { title: string }) => !!b.title && !NOT_ONE_BOOK.test(b.title)

const quoted = (s: string) => `"${s.replace(/["\\]/g, ' ').trim()}"`
const search = (q: string, limit: number) =>
  getJson<{ docs: OlSeriesDoc[] }>(`${OL}/search.json?q=${encodeURIComponent(q)}&limit=${limit}&sort=editions&fields=${FIELDS}`)

/** Every book by these people that is part of a series, and where it comes in it. */
export const partsQuestion = (authors: string[]) => `SELECT ?name ?s ?series ?part ?title ?no (MIN(YEAR(?day)) AS ?year) WHERE {
  hint:Query hint:optimizer "None" .
  VALUES ?name { ${authors.flatMap(spellings).flatMap((n) => ['en', 'mul'].map((l) => `${JSON.stringify(n)}@${l}`)).join(' ')} }
  VALUES ?is { rdfs:label skos:altLabel }
  ?who ?is ?name . ?part wdt:P50 ?who ; p:P179 ?in . ?in ps:P179 ?s .
  OPTIONAL { ?in pq:P1545 ?no }
  OPTIONAL { ?part wdt:P577 ?day }
  ?s rdfs:label ?series . FILTER(LANG(?series) IN ("en", "mul"))
  ?part rdfs:label ?title . FILTER(LANG(?title) IN ("en", "mul"))
  FILTER NOT EXISTS { ?smaller wdt:P179 ?part }
} GROUP BY ?name ?s ?series ?part ?title ?no LIMIT ${1500 + 300 * authors.length}`

/** "2" and "2.5" are places in a series. "1-4" is a boxed set. */
const place = (no?: string | null): string | null => no?.trim().match(/^\d{1,3}(\.\d+)?$/)?.[0].replace(/^0+(?=\d)/, '') ?? null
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

const beforeSubtitle = (title: string) => splitSeries(title).title.split(/\s*:\s+/)[0]

/** A series that nobody has written down, but that the titles give away: "He Who Fights with Monsters 9". */
function fromTitles<B extends Pick<FoundBook, 'title' | 'series' | 'seriesNo'>>(book: Member, others: B[]): Listed<B>[] {
  const base = beforeSubtitle(book.title)
  for (const name of [book.series, base, base.replace(/,?\s+((book|volume|vol\.?)\s+)?\d{1,2}$/i, '')]) {
    if (!name) continue
    const numbered = others.flatMap((b) => {
      if (b.seriesNo && sameSeries(b.series, name)) return [b]
      const no = [b.title, beforeSubtitle(b.title)].map((t) => (plain(t).startsWith(plain(name) + ' ') ? place(plain(t).slice(plain(name).length).replace(/^ (book |volume |vol )?/, '')) : null)).find(Boolean)
      return no ? [{ ...b, seriesNo: no }] : []
    })
    if (!numbered.length) continue
    // The first one seldom says that it is. When several could be it, only the one with just that name is.
    const called = others.filter((b) => plain(beforeSubtitle(b.title)) === plain(name) && !(b.seriesNo && sameSeries(b.series, name)))
    const first = numbered.some((b) => b.seriesNo === '1') ? [] : called.length === 1 ? called : called.filter((b) => plain(b.title) === plain(name))
    const books = [...first.map((b) => ({ ...b, seriesNo: '1' })), ...numbered]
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

/** A series as Open Library has it. */
interface OlSeries {
  name: string
  docs: { doc: OlSeriesDoc; no?: string }[]
}

/** Puts together what Wikidata and Open Library say about the series someone wrote. */
function everySeries(author: string, wiki: WikiPart[], shelves: OlSeries[]): Listed[] {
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
  return all
}
const numbered = (s: Listed) => s.books.filter((b) => b.seriesNo).length
/** A film and its soundtrack can be a series too. */
const real = (s: Listed, _: number, list: Listed[]) => numbered(s) > 0 || !list.some(numbered)
const tidyName = (name: string) => name.replace(/\s+series$/i, '')

/** The series a book is in. `alias` is another title it goes by. */
export function sortOut(book: Member, wiki: WikiPart[], shelves: OlSeries[], byAuthor: OlSeriesDoc[], alias = book.title): SeriesAnswer {
  const called = indexOf([book, { title: alias, authors: book.authors }])
  const all = everySeries(firstAuthor(book.authors), wiki, shelves)
  const others = once(byAuthor.filter((d) => oneBook(d) && (!d.language || d.language.includes('eng'))).map((d) => ({ ...asBook(d), ...splitSeries(d.title) })))
  const mine = all.filter((s) => s.books.length > 1 && (s.books.some((b) => called.find(b)) || sameSeries(s.name, book.series)))
  const known = byAuthor.filter(oneBook).map(asBook)
  const series = (mine.length ? mine : fromTitles(book, others))
    .filter(real)
    .map((s): Series => {
      const name = tidyName(s.name)
      const books = lay(s.books)
      // Covers and dates come from the author's other books, but not the books themselves.
      return { name, books: blend(books, known, false).slice(0, books.length).map((b, i) => ({ ...b, series: name, main: books[i].main })) }
    })
    .sort((a, b) => Number(sameSeries(b.name, book.series)) - Number(sameSeries(a.name, book.series)) || numbered(b) - numbered(a))
  return { series, others }
}

type Shelved = Pick<Book, 'id' | 'title' | 'authors' | 'isbn' | 'series' | 'seriesNo'>

/** Which books of a series are on the shelf already, by the place in the list. */
export function onShelf(list: FoundBook[], name: string | null, shelf: Shelved[]): (string | null)[] {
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

/* ---------- Books that don't say which series they are in ---------- */

/**
 * What the shelf calls a series. A reader can have a name of their own for it, such as "ACOTAR",
 * and then the rest of the books go by that too, or they wouldn't stand together.
 */
export function calledHere(s: { name: string; books: FoundBook[] }, all: { name: string }[], shelf: Shelved[], ids = onShelf(s.books, s.name, shelf)): string {
  const here = shelf.filter((b) => {
    if (!b.series || sameSeries(b.series, s.name)) return !!b.series
    const no = s.books[ids.indexOf(b.id)]?.seriesNo
    return ids.includes(b.id) && !all.some((x) => sameSeries(x.name, b.series)) && (!no || !b.seriesNo || place(b.seriesNo) === no)
  })
  return mostCommon(here.map((b) => b.series!)) ?? tidyName(s.name)
}

export type InSeries = Record<string, { series: string; seriesNo: string | null }>

/** A book that could do with a series, or with its place in one. An empty name is one that a reader took out on purpose. */
export const unplaced = (b: Pick<Book, 'series' | 'seriesNo'>) => b.series === null || (!!b.series && b.seriesNo === null)

/** Remembers what each title says, because the shelf is gone over again after every change. */
const remembered = <T,>(read: (title: string) => T) => {
  const seen = new Map<string, T>()
  return (title: string): T => {
    if (!seen.has(title)) seen.set(title, read(title))
    return seen.get(title)!
  }
}
const told = remembered<Told | null>(readTitle)
const perhaps = remembered<string | null>(perhapsSeries)

/** Works out the series that the titles on the shelf give away. This asks nobody, so it takes no time. */
export function ownSeries(shelf: Shelved[]): InSeries {
  const out: InSeries = {}
  for (const books of groupBy(shelf, (b) => (b.authors ? personKey(b.authors) : '')).values()) {
    if (!books.some(unplaced)) continue
    const says = new Map(books.map((b) => [b.id, b.series === '' ? null : told(b.title)]))
    const named = [...says.values()].filter((t) => !!t)
    const times = (name: string) =>
      books.filter((b) => { const t = says.get(b.id); return sameSeries(b.series, name) || sameSeries(t?.series, name) || sameSeries(t?.or, name) }).length
    // "Lantern Road: Ember Falls, Book 2" can be read both ways. The name that more books share is the series.
    for (const [id, t] of says) if (t?.or && times(t.or) > times(t.series)) says.set(id, { series: t.or, seriesNo: t.seriesNo })
    // "A Hercule Poirot Mystery" is a series once there are two of them.
    const maybe = books.map((b) => (b.series === '' || says.get(b.id) ? null : perhaps(b.title)))
    maybe.forEach((name, i) => {
      if (name && maybe.filter((m) => sameSeries(m, name)).length + books.filter((b) => sameSeries(b.series, name)).length + named.filter((t) => sameSeries(t.series, name)).length > 1) {
        says.set(books[i].id, { series: name, seriesNo: null })
      }
    })
    // "Lantern Road: Ember Falls", "Lantern Road: Hollow Hill" and one more like that are a series, even if nobody numbered them.
    const front = books.map((b) => (/:\s/.test(b.title) ? beforeSubtitle(b.title) : null))
    front.forEach((name, i) => {
      if (!name || books[i].series === '' || says.get(books[i].id)) return
      if (books.filter((b, n) => b.series !== '' && (sameSeries(front[n], name) || sameSeries(b.series, name))).length > 2) says.set(books[i].id, { series: name, seriesNo: null })
    })
    /** What the shelf calls it. A reader can have a name of their own for it, such as "ACOTAR". */
    const called = (name: string) => {
      const here = books.filter((b) => b.series && sameSeries(b.series, name)).map((b) => b.series!)
      const alias = books.filter((b) => b.series && sameSeries(says.get(b.id)?.series, name) && (!b.seriesNo || b.seriesNo === says.get(b.id)?.seriesNo)).map((b) => b.series!)
      return mostCommon(here) ?? mostCommon(alias) ?? mostCommon([...says.values()].flatMap((t) => (t && sameSeries(t.series, name) ? [t.series] : [])).sort((a, b) => b.length - a.length)) ?? name
    }
    const put = (b: Shelved, name: string, seriesNo: string | null) => {
      if (b.series === null || (b.series && b.seriesNo === null && seriesNo && sameSeries(b.series, name))) out[b.id] = { series: b.series || name, seriesNo: b.seriesNo ?? seriesNo }
    }
    for (const b of books) {
      const t = says.get(b.id)
      if (t) put(b, called(t.series), t.seriesNo)
    }
    // "Goblin Accountant" and "Goblin Accountant 2" give each other away.
    const after = books.map((b) => (out[b.id] ? { ...b, ...out[b.id] } : b))
    for (const b of after.filter(unplaced)) {
      const [s] = fromTitles(b, after)
      const no = s?.books.find((x) => x.id === b.id)?.seriesNo
      if (no) put(books.find((x) => x.id === b.id)!, called(s.name), no)
    }
  }
  return out
}

/** Works out the series of one author's books on the shelf. */
export function whichSeries(author: string, shelf: Shelved[], wiki: WikiPart[], shelves: OlSeries[]): InSeries {
  const found = new Map<string, { name: string; no: string | null; size: number }[]>()
  const listed = everySeries(author, wiki, shelves).filter((x) => x.books.length > 1 && numbered(x))
  for (const s of listed) {
    const ids = onShelf(s.books, s.name, shelf)
    const name = calledHere(s, listed, shelf, ids)
    ids.forEach((id, i) => id && found.set(id, [...(found.get(id) ?? []), { name, no: s.books[i].seriesNo ?? null, size: numbered(s) }]))
  }
  const known = shelf.filter((b) => b.series)
  const out: InSeries = {}
  for (const b of shelf) {
    const all = found.get(b.id) ?? []
    for (const s of fromTitles(b, shelf)) all.push({ name: s.name, no: s.books.find((x) => x.id === b.id)?.seriesNo ?? null, size: 0 })
    // What the shelf already calls it wins. After that, a place in the series says more than being near it, and a saga more than a trilogy.
    const said = (x: { name: string }) => known.find((k) => sameSeries(k.series, x.name))?.series
    const best = all.sort((x, y) => Number(!!said(y)) - Number(!!said(x)) || Number(!!y.no) - Number(!!x.no) || y.size - x.size)[0]
    if (b.series) {
      const no = all.find((x) => sameSeries(x.name, b.series))?.no
      if (b.seriesNo === null && no) out[b.id] = { series: b.series, seriesNo: no }
    } else if (best) out[b.id] = { series: said(best) ?? best.name, seriesNo: best.no }
  }
  return out
}

/** Asks about the books of several authors at once. `sure` is false when only one of the two answered, undefined when neither did. */
export async function nameSeries(authors: string[], shelf: Shelved[]): Promise<{ of: InSeries; sure: boolean } | undefined> {
  const [wiki, ol] = await Promise.all([
    ask<WikiPart>(partsQuestion(authors)),
    search(`series_key:* AND author:(${authors.flatMap(spellings).map(quoted).join(' OR ')})`, 1000),
  ])
  if (!wiki && !ol) return undefined
  const of: InSeries = {}
  for (const author of authors) {
    const names = spellings(author)
    const shelves = new Map<string, OlSeries>()
    for (const doc of ol?.docs ?? []) {
      if (!doc.author_name?.some((n) => authorKey(n) === authorKey(author))) continue
      doc.series_key?.forEach((k, i) => {
        if (!doc.series_name?.[i]) return
        const s = shelves.get(k) ?? { name: doc.series_name[i], docs: [] }
        shelves.set(k, s)
        s.docs.push({ doc, no: doc.series_position?.[i] })
      })
    }
    const mine = shelf.filter((b) => firstAuthor(b.authors) === author)
    Object.assign(of, whichSeries(author, mine, (wiki ?? []).filter((r) => names.includes(r.name?.value ?? '')), [...shelves.values()]))
  }
  return { of, sure: !!wiki && !!ol }
}

/* ---------- One book, by what is printed in its editions ---------- */

export interface OlEditionDoc {
  title?: string
  subtitle?: string
  series?: string[]
  publishers?: string[]
  languages?: { key: string }[]
}
/** What a publisher calls a row of its own books. */
const PUBLISHERS =
  /\b(classics?|penguin|puffin|vintage|signet|bantam|folio|everyman'?s?|oxford|norton|dover|wordsworth|collins|barnes|harlequin|silhouette|mills (and|&) boon|avon|berkley|paperbacks?|hardcovers?|press|publish\w*|editions?|large print|thorndike|readers?|reading|literature|bestsellers?|collection|book club|reese'?s?|oprah'?s?|audio|sparknotes|study|masterpieces?|mass market|modern library|library of|public library|fiction|contemporar\w+|electronic resource|kindle|movie|film|studios?|brilliance\w*|audible|works of|selected works|collected works)\b|\bbooks$/i

/** The series that the editions of a book mention, the most mentioned first. */
export function fromEditions(editions: OlEditionDoc[]): { name: string; no: string | null }[] {
  const english = editions.filter((e) => !e.languages?.length || e.languages.some((l) => l.key.endsWith('/eng')))
  const said = english
    .flatMap((e) => {
      const all = [...(e.series ?? []).map(readSeries), readTitle([e.title, e.subtitle].filter(Boolean).join(': '))].filter((t) => !!t)
      const own = all.filter((t) => !PUBLISHERS.test(t.series) && !e.publishers?.some((p) => sameSeries(p, t.series)))
      // An edition has one vote for each name.
      return [...new Map(own.map((t) => [seriesKey(t.series), t])).values()]
    })
  const groups = [...groupBy(said, (t) => seriesKey(t.series)).values()].sort((a, b) => b.length - a.length)
  return groups
    // Old books come out in a new row of some publisher every few years. A series of its own is what most of them agree on.
    .filter((g) => {
      const numbered = g.some((t) => place(t.seriesNo))
      return g.length > 1 && numbered ? true : g.length >= said.length * 0.4 && g.length >= english.length * (numbered ? 0.03 : 0.1)
    })
    .map((g) => ({ name: tidyName(mostCommon(g.map((t) => t.series))!), no: mostCommon(g.map((t) => place(t.seriesNo)).filter((n) => !!n) as string[]) ?? null }))
}

/** Asks Open Library what the editions of one book say. Undefined when nobody answered. */
export async function askEditions(book: Pick<Shelved, 'title' | 'authors'>): Promise<{ name: string; no: string | null }[] | undefined> {
  const same = new ShelfIndex([{ id: 'x', title: book.title, authors: book.authors, isbn: null }])
  const author = firstAuthor(book.authors)
  // "Zodiac Academy: The Awakening" can be listed as just "The Awakening".
  const names = [book.title.split(/\s*[:(]/)[0], book.title.split(/:\s+/)[1]].filter(Boolean)
  for (const name of names) {
    const q = `title:${quoted(name)} author:${quoted(author)}`
    const found = await getJson<{ docs: (OlSeriesDoc & { key: string })[] }>(`${OL}/search.json?q=${encodeURIComponent(q)}&limit=5&sort=editions&fields=key,${FIELDS}`)
    if (found === undefined) return undefined
    const docs = found?.docs ?? []
    const work = docs.find((d) =>
      oneBook(d) &&
      // It can be filed as "Zodiac Academy 2: Ruthless Fae", with the writers the other way round.
      ([d.title, d.title.split(/:\s+/).at(-1)!].some((title) => (d.author_name ?? ['']).some((authors) => same.find({ title, authors }))) || (name !== names[0] && plain(d.title) === plain(name)))) ??
      // It was asked for by title and author, so when only one book has both, that's it, whatever it is filed under.
      (docs.length === 1 && oneBook(docs[0]) ? docs[0] : undefined)
    if (!work) continue
    if (work.series_name?.length) return work.series_name.map((s, i) => ({ name: tidyName(s), no: place(work.series_position?.[i]) }))
    const editions = await getJson<{ entries: OlEditionDoc[] }>(`${OL}${work.key}/editions.json?limit=60`)
    return editions === undefined ? undefined : fromEditions(editions?.entries ?? [])
  }
  return []
}

/** Picks the name that the shelf already has for one of these, or else the first. */
export function pickSeries(book: Shelved, said: { name: string; no: string | null }[], shelf: Shelved[]): InSeries {
  const here = shelf.filter((b) => b.series && b.id !== book.id && authorKey(firstAuthor(b.authors)) === authorKey(firstAuthor(book.authors)))
  if (book.series) {
    const no = said.find((s) => sameSeries(s.name, book.series))?.no
    return no ? { [book.id]: { series: book.series, seriesNo: no } } : {}
  }
  const known = said.flatMap((s) => { const b = here.find((x) => sameSeries(x.series, s.name)); return b ? [{ name: b.series!, no: s.no }] : [] })
  const best = known[0] ?? said[0]
  return best ? { [book.id]: { series: best.name, seriesNo: best.no } } : {}
}

/* ---------- The whole series of one book ---------- */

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
    author ? ask<WikiPart>(partsQuestion([author])) : [],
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
