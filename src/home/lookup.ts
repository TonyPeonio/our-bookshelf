import { pickGenre } from '../../shared/genre.ts'
import { ShelfIndex, splitSeries } from '../../shared/match.ts'
import { toIsbn13 } from '../../shared/isbn.ts'
import type { FoundBook } from '../../shared/types.ts'

export const OL = 'https://openlibrary.org'
export const DOC_FIELDS = 'title,subtitle,author_name,cover_i,number_of_pages_median,first_publish_year,subject'

export interface OlDoc {
  title: string
  subtitle?: string
  author_name?: string[]
  cover_i?: number
  number_of_pages_median?: number
  first_publish_year?: number
  subject?: string[]
}
interface OlEdition {
  title: string
  subtitle?: string
  authors?: { name: string }[]
  number_of_pages?: number
  cover?: { medium?: string; large?: string }
  subjects?: { name: string }[]
}
/** Undefined means nobody answered, which is not the same as an answer of "never heard of it". */
export async function getJson<T>(url: string): Promise<T | null | undefined> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000), referrerPolicy: 'no-referrer' })
    // 429 is "not so fast".
    return res.ok ? ((await res.json()) as T) : res.status >= 500 || res.status === 429 ? undefined : null
  } catch {
    return undefined
  }
}
export const NO_ANSWER = 'Open Library didn’t answer. Check your connection and try again.'

const olCover = (id?: number) => (id ? `https://covers.openlibrary.org/b/id/${id}-L.jpg` : null)

function fullTitle(title: string, subtitle?: string): string {
  return subtitle && !title.toLowerCase().includes(subtitle.toLowerCase()) && subtitle.length < 60
    ? `${title}: ${subtitle}`
    : title
}

export function fromDoc(d: OlDoc): FoundBook {
  return {
    ...splitSeries(fullTitle(d.title, d.subtitle)),
    authors: (d.author_name ?? []).slice(0, 3).join(', '),
    pages: d.number_of_pages_median ?? null,
    year: d.first_publish_year ?? null,
    genre: pickGenre(d.subject ?? []),
    coverUrl: olCover(d.cover_i),
  }
}

const seen = new Map<string, FoundBook>()

/** The book with this barcode, or null if nobody knows it. */
export async function lookupIsbn(isbn: string): Promise<FoundBook | null> {
  const saved = seen.get(isbn)
  if (saved) return saved
  const [editions, works] = await Promise.all([
    getJson<Record<string, OlEdition>>(`${OL}/api/books?bibkeys=ISBN:${isbn}&jscmd=data&format=json`),
    getJson<{ docs: OlDoc[] }>(`${OL}/search.json?q=isbn:${isbn}&limit=1&fields=${DOC_FIELDS}`),
  ])
  const edition = editions?.[`ISBN:${isbn}`]
  const work = works?.docs?.[0] ? fromDoc(works.docs[0]) : null
  if (!edition && !work) {
    if (editions === undefined || works === undefined) throw new Error(NO_ANSWER)
    return null
  }
  // The edition knows the exact copy in hand. The work fills in what everyone agrees on.
  const book: FoundBook = edition
    ? {
        ...splitSeries(fullTitle(edition.title, edition.subtitle)),
        isbn,
        authors: work?.authors || (edition.authors ?? []).map((a) => a.name).slice(0, 3).join(', '),
        pages: edition.number_of_pages ?? work?.pages ?? null,
        year: work?.year ?? null,
        genre: work?.genre ?? pickGenre((edition.subjects ?? []).map((s) => s.name)),
        coverUrl: edition.cover?.large ?? edition.cover?.medium ?? work?.coverUrl ?? null,
      }
    : { ...work!, isbn }
  seen.set(isbn, book)
  return book
}

export async function searchBooks(q: string, limit = 12): Promise<FoundBook[]> {
  const isbn = toIsbn13(q)
  if (isbn) {
    const one = await lookupIsbn(isbn)
    return one ? [one] : []
  }
  const found = await getJson<{ docs: OlDoc[] }>(`${OL}/search.json?q=${encodeURIComponent(q)}&limit=${limit}&fields=${DOC_FIELDS}`)
  if (found === undefined) throw new Error(NO_ANSWER)
  return (found?.docs ?? []).filter((d) => d.title).map(fromDoc)
}

/** Signs such as "&" and "?" mean something else to a search. */
const words = (s: string) => s.replace(/[^\p{L}\p{M}\p{N}'’.-]+|(?<!\S)-+|-+(?!\S)/gu, ' ').trim()

async function findByName(title: string, authors: string): Promise<FoundBook | null> {
  const candidates = await searchBooks(words(`${title.split(':')[0]} ${authors.split(/[,;&]/)[0]}`), 6)
  // Only trust a result that is recognisably the same book.
  const same = new ShelfIndex([{ id: 'x', title, authors, isbn: null }])
  const matches = candidates.filter((c) => same.find({ title: c.title, authors: c.authors }))
  const best = matches.find((c) => c.coverUrl) ?? matches[0]
  return best ? { ...best, pages: best.pages ?? matches.find((c) => c.pages)?.pages ?? null } : null
}

/** The rest of the details of a book we only know by name. Null if nobody knows it, undefined if nobody answered. */
export async function findDetails(b: { title: string; authors: string; isbn: string | null }): Promise<FoundBook | null | undefined> {
  try {
    const copy = b.isbn ? await lookupIsbn(b.isbn) : null
    if (copy?.coverUrl && copy.pages) return copy
    // "Zodiac Academy: The Awakening" can be listed as just "The Awakening".
    const rest = b.authors && b.title.split(/:\s+/).slice(1).join(': ')
    const found = (await findByName(b.title, b.authors)) ?? (rest ? await findByName(rest, b.authors) : null)
    return found ? { ...found, isbn: b.isbn, pages: copy?.pages ?? found.pages, coverUrl: copy?.coverUrl ?? found.coverUrl } : copy
  } catch {
    return undefined
  }
}
