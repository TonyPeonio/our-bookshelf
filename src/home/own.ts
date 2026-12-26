import { genreInTitle } from '../../shared/genre.ts'
import { groupBy, mostCommon } from '../../shared/lists.ts'
import { hasRead, type Book, type ReaderId, type Reading } from '../../shared/types.ts'
import { places } from '../shelf/together.ts'

/* What the shelf can work out by itself, without asking anyone. */

type Shelved = Pick<Book, 'id' | 'title' | 'authors' | 'series' | 'seriesNo' | 'year' | 'genre' | 'lookedUpAt'>

/** Genres for the books without one: what the title says, or else what the rest of the series is, or the author's other books. */
export function ownGenres(shelf: Shelved[]): Record<string, string> {
  const out: Record<string, string> = {}
  if (!shelf.some((b) => b.genre === null)) return out
  const at = places(shelf)
  const sorted = (key: 'series' | 'author') => groupBy(shelf.filter((b) => b.genre && at.get(b.id)![key]), (b) => at.get(b.id)![key])
  const [series, authors] = [sorted('series'), sorted('author')]
  for (const b of shelf) {
    // An empty genre is one that a reader took out.
    if (b.genre !== null) continue
    const { series: s, author } = at.get(b.id)!
    const by = (authors.get(author) ?? []).map((x) => x.genre!)
    // Someone who only ever wrote one kind of book probably did so again. But if it can be looked up, that is better.
    const usual = b.lookedUpAt && by.length > 1 && new Set(by).size === 1 ? by[0] : undefined
    const genre = genreInTitle(b.title) ?? mostCommon((series.get(s) ?? []).map((x) => x.genre!)) ?? usual
    if (genre) out[b.id] = genre
  }
  return out
}

/**
 * The books that come before the last one someone read in a series. Whoever read the second to the fourth has read the first,
 * but maybe not the fifth. Books they said something about are left alone, and so are the ones whose mark they took away.
 */
export function readBefore(f: { books: (Shelved & { removedAt?: number | null })[]; readings: Reading[]; unmarked: string[] }, reader: ReaderId): string[] {
  const books = f.books.filter((b) => !b.removedAt)
  const at = places(books)
  const mine = new Map(f.readings.filter((r) => r.readerId === reader).map((r) => [r.bookId, r]))
  const unmarked = new Set(f.unmarked)
  return [...groupBy(books.filter((b) => at.get(b.id)!.series), (b) => at.get(b.id)!.series).values()].flatMap((all) => {
    const numbered = all.filter((b) => /^\d+(\.\d+)?$/.test(b.seriesNo ?? ''))
    const last = Math.max(0, ...numbered.filter((b) => hasRead(mine.get(b.id))).map((b) => Number(b.seriesNo)))
    // A story in between, or one from before it all began, is easily skipped.
    return numbered.filter((b) => /^[1-9]\d*$/.test(b.seriesNo!) && Number(b.seriesNo) < last && !mine.has(b.id) && !unmarked.has(b.id + '/' + reader)).map((b) => b.id)
  })
}
