import { expect, it } from 'vitest'
import { arrangeBooks, packShelves } from '../src/shelf/layout.ts'
import { matchSets } from '../src/shelf/sets.ts'
import type { BookView } from '../src/store.ts'

const book = (id: string, i: number): BookView => ({
  id, title: 'Title ' + i, authors: `Some Writer${i % 9}`, series: null, seriesNo: null, isbn: null, year: null, coverUrl: null, spine: null,
  pages: i % 3 ? (i * 131) % 1200 : null, genre: ['Fantasy', 'A very long genre name indeed', null][i % 3], country: null, addedBy: null, addedAt: i, lookedUpAt: null,
  by: {}, sources: [], lent: [], loved: false,
})

it.each([290, 302, 330, 360, 700, 1152])('every book has its own place on a shelf %i wide', (width) => {
  for (let n = 1; n <= 90; n++) {
    const plain = Array.from({ length: n }, (_, i) => book(`${width}-${n}-${i}`, i))
    // Two in three writers wrote a series.
    const inSeries = plain.map((b, i) => (i % 9 % 3 ? { ...b, series: 'Series ' + (i % 9), seriesNo: String(Math.floor(i / 9) + 1) } : b))
    const sets = matchSets(inSeries)
    const books = inSeries.map((b) => ({ ...b, set: sets.get(b.id) ?? null }))
    for (const how of ['newest', 'genre', 'author', 'series'] as const) {
      const shelves = packShelves(arrangeBooks(books, how), width, width < 600 ? 160 : 190, 3)
      expect(shelves.flatMap((s) => s.books)).toHaveLength(n)
      for (const { books: row, ornament } of shelves) {
        const wrong = row.filter((b, i) => {
          const next = row[i + 1]
          return b.x < 0 || b.x + b.w > width || (next && b.x + b.w > next.x) || (ornament && b.x < ornament.x + 20 && b.x + b.w > ornament.x + 4)
        })
        expect(wrong, `${n} books by ${how}`).toEqual([])
      }
    }
  }
})
