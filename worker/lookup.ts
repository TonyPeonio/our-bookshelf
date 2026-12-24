import { pickGenre } from '../shared/genre.ts'
import { toIsbn13 } from '../shared/isbn.ts'
import { ShelfIndex, splitSeries } from '../shared/match.ts'
import type { FoundBook } from '../shared/types.ts'
import type { Env } from './auth.ts'

const OL = 'https://openlibrary.org'
const FIELDS = 'title,subtitle,author_name,cover_i,number_of_pages_median,first_publish_year,subject'

interface OlDoc {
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
interface GoogleVolume {
  volumeInfo: {
    title: string
    subtitle?: string
    authors?: string[]
    pageCount?: number
    publishedDate?: string
    categories?: string[]
    imageLinks?: { thumbnail?: string }
    industryIdentifiers?: { type: string; identifier: string }[]
  }
}

/** Book data services are other people's computers: slow or broken answers count as no answer. */
async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'HomeBookshelf/1.0' },
      signal: AbortSignal.timeout(9000),
    })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

const olCover = (id?: number) => (id ? `https://covers.openlibrary.org/b/id/${id}-L.jpg` : null)

function fullTitle(title: string, subtitle?: string): string {
  return subtitle && !title.toLowerCase().includes(subtitle.toLowerCase()) && subtitle.length < 60
    ? `${title}: ${subtitle}`
    : title
}

function fromDoc(d: OlDoc): FoundBook {
  return {
    ...splitSeries(fullTitle(d.title, d.subtitle)),
    authors: (d.author_name ?? []).slice(0, 3).join(', '),
    pages: d.number_of_pages_median ?? null,
    year: d.first_publish_year ?? null,
    genre: pickGenre(d.subject ?? []),
    coverUrl: olCover(d.cover_i),
  }
}

function fromGoogle(v: GoogleVolume): FoundBook {
  const i = v.volumeInfo
  const id = i.industryIdentifiers?.map((x) => toIsbn13(x.identifier)).find(Boolean)
  return {
    ...splitSeries(fullTitle(i.title, i.subtitle)),
    authors: (i.authors ?? []).slice(0, 3).join(', '),
    isbn: id ?? null,
    pages: i.pageCount || null,
    year: Number(i.publishedDate?.slice(0, 4)) || null,
    genre: pickGenre(i.categories ?? []),
    coverUrl: i.imageLinks?.thumbnail?.replace(/^http:/, 'https:').replace('&edge=curl', '') ?? null,
  }
}

async function google(env: Env, q: string, limit: number): Promise<FoundBook[]> {
  // Google answers nobody without a key any more, so this only runs when one is set up.
  if (!env.GOOGLE_BOOKS_KEY) return []
  const url = `https://www.googleapis.com/books/v1/volumes?maxResults=${limit}&q=${encodeURIComponent(q)}&key=${env.GOOGLE_BOOKS_KEY}`
  const found = await getJson<{ items?: GoogleVolume[] }>(url)
  return (found?.items ?? []).map(fromGoogle)
}

export async function lookupIsbn(env: Env, isbn: string): Promise<FoundBook | null> {
  const saved = await env.DB.prepare('SELECT found FROM lookups WHERE isbn = ?').bind(isbn).first<{ found: string }>()
  if (saved) return JSON.parse(saved.found) as FoundBook

  const [editions, works] = await Promise.all([
    getJson<Record<string, OlEdition>>(`${OL}/api/books?bibkeys=ISBN:${isbn}&jscmd=data&format=json`),
    getJson<{ docs: OlDoc[] }>(`${OL}/search.json?q=isbn:${isbn}&limit=1&fields=${FIELDS}`),
  ])
  const edition = editions?.[`ISBN:${isbn}`]
  const work = works?.docs[0] ? fromDoc(works.docs[0]) : null
  let book: FoundBook | null = null
  if (edition) {
    // The edition knows the exact copy in hand. The work fills in what everyone agrees on.
    book = {
      ...splitSeries(fullTitle(edition.title, edition.subtitle)),
      authors: work?.authors || (edition.authors ?? []).map((a) => a.name).slice(0, 3).join(', '),
      pages: edition.number_of_pages ?? work?.pages ?? null,
      year: work?.year ?? null,
      genre: work?.genre ?? pickGenre((edition.subjects ?? []).map((s) => s.name)),
      coverUrl: edition.cover?.large ?? edition.cover?.medium ?? work?.coverUrl ?? null,
    }
  } else if (work) {
    book = work
  }
  if (!book || !book.coverUrl || !book.authors) {
    const [g] = await google(env, `isbn:${isbn}`, 1)
    if (g) book = book ? fillBlanks(book, g) : g
  }
  if (!book) return null
  book = { ...book, isbn }
  await env.DB.prepare('INSERT OR REPLACE INTO lookups (isbn, found, at) VALUES (?, ?, ?)')
    .bind(isbn, JSON.stringify(book), Date.now())
    .run()
  return book
}

export async function searchBooks(env: Env, q: string, limit = 12): Promise<FoundBook[]> {
  const isbn = toIsbn13(q)
  if (isbn) {
    const one = await lookupIsbn(env, isbn)
    return one ? [one] : []
  }
  const found = await getJson<{ docs: OlDoc[] }>(
    `${OL}/search.json?q=${encodeURIComponent(q)}&limit=${limit}&fields=${FIELDS}`,
  )
  const docs = (found?.docs ?? []).filter((d) => d.title).map(fromDoc)
  return docs.length ? docs : google(env, q, limit)
}

/** Looks for the rest of the details of a book we only know by name. */
export async function findDetails(env: Env, b: { title: string; authors: string; isbn: string | null }) {
  if (b.isbn) {
    const hit = await lookupIsbn(env, b.isbn)
    if (hit?.coverUrl) return hit
  }
  const author = b.authors.split(/[,;&]/)[0]
  const candidates = await searchBooks(env, `${b.title.split(':')[0]} ${author}`.trim(), 6)
  // Only trust a result that is recognisably the same book.
  const same = (c: FoundBook) => new ShelfIndex([{ ...b, id: 'x', isbn: null }]).find({ title: c.title, authors: c.authors })
  const matches = candidates.filter(same)
  const best = matches.find((c) => c.coverUrl) ?? matches[0]
  return best ? { ...best, isbn: b.isbn } : null
}

export function fillBlanks(book: FoundBook, more: FoundBook): FoundBook {
  const out = { ...more, ...book }
  for (const [k, v] of Object.entries(book) as [keyof FoundBook, never][]) {
    if (v === null || v === undefined || v === '') out[k] = (more[k] ?? null) as never
  }
  return out
}

const COVER_HOSTS = /^(covers\.openlibrary\.org|books\.google\.com|(.+\.)?media-amazon\.com|images-[a-z]+\.ssl-images-amazon\.com|(.+\.)?od-cdn\.com)$/

/** Covers come through our own server, and only from places that are known to host covers. */
export function safeCoverUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    if (u.protocol === 'http:') u.protocol = 'https:'
    return u.protocol === 'https:' && COVER_HOSTS.test(u.hostname) ? u.href : null
  } catch {
    return null
  }
}

export async function fetchCover(url: string): Promise<Response> {
  const target = new URL(url)
  // Open Library otherwise answers a missing cover with a blank pixel.
  if (target.hostname === 'covers.openlibrary.org') target.searchParams.set('default', 'false')
  try {
    const res = await fetch(target, {
      headers: { accept: 'image/*', 'user-agent': 'HomeBookshelf/1.0' },
      signal: AbortSignal.timeout(12000),
    })
    const type = res.headers.get('content-type') ?? ''
    const size = Number(res.headers.get('content-length') ?? 0)
    if (!res.ok || !/^image\/(jpeg|png|webp|gif|avif)/.test(type) || size > 6_000_000) {
      return new Response(null, { status: 404 })
    }
    return new Response(res.body, {
      headers: { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable' },
    })
  } catch {
    return new Response(null, { status: 502 })
  }
}
