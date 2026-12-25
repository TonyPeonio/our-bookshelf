import { describe, expect, it } from 'vitest'
import { personKey } from '../shared/match.ts'
import { act, type ShelfFile } from '../src/home/file.ts'
import { whichSeries, type WikiPart } from '../src/home/series.ts'
import { arrangeBooks, type Arrange } from '../src/shelf/layout.ts'
import type { BookView } from '../src/store.ts'

let n = 0
/** A book. The ones made later were added later. */
const book = (title: string, authors: string, series: string | null = null, seriesNo: string | null = null, more: Partial<BookView> = {}): BookView => ({
  id: title, title, authors, series, seriesNo, isbn: null, year: null, coverUrl: null, spine: null, pages: null, genre: null, country: null, addedBy: null, addedAt: ++n, lookedUpAt: null,
  by: {}, sources: [], lent: [], loved: false, ...more,
})
const read = (finishedOn: string | null, times: number | null = null) => ({ by: { 1: { bookId: '', readerId: 1 as const, status: 'read' as const, startedOn: null, finishedOn, rating: null, note: null, times } } })
const lines = (books: BookView[], how: Arrange) => arrangeBooks(books, how, 1).map((g) => (g.label ? g.label + ': ' : '') + g.books.map((b) => b.title).join(', '))

const ROAD = 'The Lantern Road'
const SHELF = [
  book('Nightjar', 'Ada Finch', ROAD, '3'), book('Pebble', 'Bo Marsh'), book('Tidewater', 'Ada Finch', 'Lantern Road Series', '1'), book('Quillfeather', 'Ada Finch'),
  book('Evenfall', 'Ada Finch', ROAD, '10'), book('Shingle', 'Bo Marsh'), book('Hollow Hill', 'A. Finch, Bo Marsh', ROAD, '2'), book('Zinnia', 'Cleo Ash'),
]

describe('authors and series stand together', () => {
  it('newest first brings the rest along', () => {
    expect(lines(SHELF, 'newest')).toEqual(['Zinnia, Tidewater, Hollow Hill, Nightjar, Evenfall, Quillfeather, Pebble, Shingle'])
    expect(lines([...SHELF, book('Driftwood', 'Bo Marsh')], 'newest')[0]).toMatch(/^Driftwood, Pebble, Shingle, Zinnia, Tidewater/)
  })
  it('by author, with each series in order', () => expect(lines(SHELF, 'author')).toEqual(['A: Zinnia', 'F: Quillfeather, Tidewater, Hollow Hill, Nightjar, Evenfall', 'M: Pebble, Shingle']))
  it('by series, with the other series of an author next to it', () => {
    const more = [...SHELF, book('Mudlark', 'Cleo Ash', 'Marsh Tales', '1'), book('Yarrow', 'Ada Finch', 'Weeds', '1')]
    expect(lines(more, 'series')).toEqual([`${ROAD}: Tidewater, Hollow Hill, Nightjar, Evenfall`, 'Weeds: Yarrow', 'Marsh Tales: Mudlark', 'On their own: Zinnia, Quillfeather, Pebble, Shingle'])
  })
  it('a series isn’t split up because one book has another genre', () => {
    const genre = (g: string | null) => ({ genre: g })
    const books = [book('One', 'Ada Finch', ROAD, '1', genre('Fantasy')), book('Two', 'Ada Finch', ROAD, '2', genre('Romance')), book('Three', 'Ada Finch', ROAD, '3', genre('Fantasy')), book('Four', 'Ada Finch', ROAD, '4', genre(null)), book('Stew', 'Ada Finch', null, null, genre('Cooking'))]
    expect(lines(books, 'genre')).toEqual(['Cooking: Stew', 'Fantasy: One, Two, Three, Four'])
  })
  it('the days you finished them come first, and only then who wrote them', () => {
    const books = [book('One', 'Ada Finch', ROAD, '1', read('2024-05-01')), book('Pebble', 'Bo Marsh', null, null, read('2024-06-01')), book('Two', 'Ada Finch', ROAD, '2', read('2024-07-01')), book('Four', 'Ada Finch', ROAD, '4', read(null)), book('Shingle', 'Bo Marsh', null, null, read(null)), book('Three', 'Ada Finch', ROAD, '3', read(null))]
    expect(lines(books, 'finished')).toEqual(['2024: Two, Pebble, One', 'Some time ago: Three, Four, Shingle'])
  })
  it('by title is by title, and 2 comes before 10', () =>
    expect(lines([book('Goblin 10', 'Ada Finch'), book('The Gate', 'Bo Marsh'), book('Goblin 2', 'Ada Finch')], 'title')).toEqual(['G: The Gate, Goblin 2, Goblin 10']))
})

describe('who and what belong together', () => {
  it('knows a name with its initials written any way', () => {
    expect(new Set(['J.K. Marsh', 'JK Marsh', 'J. K. Marsh', 'J K Marsh, Ada Finch'].map(personKey)).size).toBe(1)
    expect(personKey('Ursula K. Le Marsh')).toBe(personKey('Ursula Le Marsh'))
    expect(personKey('Ada Marsh')).not.toBe(personKey('Bo Marsh'))
  })
  it('keeps two people with one surname apart', () =>
    expect(lines([book('A1', 'Ada Marsh'), book('B1', 'Bo Marsh'), book('A2', 'Ada Marsh'), book('B2', 'Bo Marsh')], 'author')).toEqual(['M: A1, A2, B1, B2']))
  it('tells two series of the same name apart, unless their authors took turns', () => {
    const twice = [book('Knot', 'Ada Finch', 'Twisted', '1'), book('Rope', 'Bo Marsh', 'Twisted', '1'), book('Bow', 'Ada Finch', 'Twisted', '2')]
    expect(lines(twice, 'series')).toEqual(['Twisted: Knot, Bow', 'Twisted: Rope'])
    const turns = [book('Clue One', 'Ada Finch', 'The Clues', '1'), book('Clue Three', 'Ada Finch', 'The Clues', '3'), book('Clue Two', 'Bo Marsh', 'The Clues', '2'), book('Pebble', 'Bo Marsh')]
    expect(lines(turns, 'author')).toEqual(['F: Clue One, Clue Two, Clue Three', 'M: Pebble'])
  })
  it('copes with books that nobody signed', () => expect(lines([book('Beowulf', ''), book('Pebble', 'Bo Marsh'), book('Riddles', '')], 'newest')).toEqual(['Riddles, Pebble, Beowulf']))
  it('keeps every book, whatever the arrangement', () => {
    for (const how of ['newest', 'author', 'title', 'colour', 'genre', 'series', 'finished', 'times'] as const) {
      expect(arrangeBooks(SHELF, how, 1).flatMap((g) => g.books.map((b) => b.id)).sort(), how).toEqual(SHELF.map((b) => b.id).sort())
    }
  })
})

describe('books that don’t say which series they are in', () => {
  const part = (series: string, no: string | null, title: string): WikiPart => ({ s: { value: series }, series: { value: series }, part: { value: title }, title: { value: title }, ...(no && { no: { value: no } }) })
  const wiki = [
    part(ROAD, '1', 'Tidewater'), part(ROAD, '2', 'Hollow Hill'), part(ROAD, '3', 'Nightjar'), part('Hill Duology', '1', 'Hollow Hill'), part('Hill Duology', '2', 'Under Hill'),
    part('Pocket Classics', null, 'Quillfeather'), part('Pocket Classics', null, 'Tidewater'), part('Weeds', '1', 'Yarrow'),
  ]
  const ask = (...books: BookView[]) => whichSeries('Ada Finch', books, wiki, [])
  it('are looked up by title', () =>
    expect(ask(book('Tidewater', 'Ada Finch'), book('The Lantern Road: Nightjar', 'Ada Finch'), book('Quillfeather', 'Ada Finch'), book('Yarrow', 'Ada Finch'))).toEqual({
      Tidewater: { series: ROAD, seriesNo: '1' }, 'The Lantern Road: Nightjar': { series: ROAD, seriesNo: '3' },
    }))
  it('go by the name the shelf already has', () => {
    expect(ask(book('Hollow Hill', 'Ada Finch'))['Hollow Hill']).toEqual({ series: ROAD, seriesNo: '2' })
    expect(ask(book('Hollow Hill', 'Ada Finch'), book('Under Hill', 'Ada Finch', 'The Hill Duology', '2'))['Hollow Hill']).toEqual({ series: 'The Hill Duology', seriesNo: '1' })
  })
  it('get only a number when they do say', () => expect(ask(book('Nightjar', 'Ada Finch', 'Lantern Road'), book('Tidewater', 'Ada Finch', 'My own shelf'))).toEqual({ Nightjar: { series: 'Lantern Road', seriesNo: '3' } }))
  it('can give it away themselves', () => {
    const goblins = ['Goblin Accountant: A Cosy Adventure', 'Goblin Accountant 2: A Cosy Adventure', 'Goblin Accountant 11', 'Goblin Market'].map((t) => book(t, 'Ada Finch'))
    expect(Object.values(ask(...goblins))).toEqual(['1', '2', '11'].map((seriesNo) => ({ series: expect.stringMatching(/^Goblin Accountant$/), seriesNo })))
    expect(ask(book('Star Tales: Ember', 'Ada Finch'), book('Star Tales: Ash', 'Ada Finch'), book('Apollo 13', 'Ada Finch'))).toEqual({})
  })

  const saved = (series: string | null, seriesNo: string | null = null) =>
    act({ version: 1, rev: 1, name: '', libbyUrl: null, readers: [], cards: [], unmarked: [], skipped: [], readings: [], sources: [], books: [{ ...book('Tidewater', 'Ada Finch', series, seriesNo), importId: null, removedAt: null }] } as ShelfFile, {
      do: 'inSeries', of: { Tidewater: { series: ROAD, seriesNo: '1' } },
    }).file!.books.map((b) => [b.series, b.seriesNo])[0]
  it('never lose what someone wrote down, or took out', () => {
    expect(saved(null)).toEqual([ROAD, '1'])
    expect(saved(ROAD)).toEqual([ROAD, '1'])
    expect(saved(ROAD, '7')).toEqual([ROAD, '7'])
    expect(saved('My own')).toEqual(['My own', null])
    expect(saved('')).toEqual(['', null])
  })
})
