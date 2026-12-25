import { groupBy, median } from '../../shared/lists.ts'
import type { Book } from '../../shared/types.ts'
import { places, type Place } from './together.ts'

/** What a novel usually has, for when there is nothing else to go by. */
export const TYPICAL = 320

/** How many pages each book has, by its id. Where nobody knows, about as many as the rest of its series, or else its author's other books. */
export function lengths(books: Book[], at = places(books)): Map<string, number> {
  const usual = (key: (p: Place) => string) => {
    const known = books.filter((b) => b.pages && key(at.get(b.id)!))
    return new Map([...groupBy(known, (b) => key(at.get(b.id)!))].map(([k, own]) => [k, median(own.map((b) => b.pages!))]))
  }
  const [inSeries, byAuthor] = [usual((p) => p.series), usual((p) => p.author)]
  return new Map(books.map((b) => {
    const { series, author } = at.get(b.id)!
    return [b.id, b.pages || (inSeries.get(series) ?? byAuthor.get(author) ?? TYPICAL)]
  }))
}
