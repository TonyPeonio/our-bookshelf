import { describe, expect, it } from 'vitest'
import type { Book } from '../shared/types.ts'
import { act, type ShelfFile } from '../src/home/file.ts'
import { whichSeries, type WikiPart } from '../src/home/series.ts'
import { spineSize } from '../src/shelf/layout.ts'
import { lengths } from '../src/shelf/length.ts'
import { apart, CLOTHS } from '../src/shelf/palette.ts'
import { matchSets } from '../src/shelf/sets.ts'
import { authorsTogether, volume } from '../src/shelf/together.ts'
import type { BookView } from '../src/store.ts'

let n = 0
const book = (title: string, authors: string, series: string | null = null, seriesNo: string | null = null, more: Partial<Book> = {}): Book => ({
  id: title, title, authors, series, seriesNo, isbn: null, year: null, coverUrl: null, spine: null, pages: null, genre: null, country: null, addedBy: null, addedAt: ++n, lookedUpAt: null, ...more,
})
/** A series of so many books. */
const run = (name: string, author: string, size: number, more: Partial<Book> = {}) => Array.from({ length: size }, (_, i) => book(`${name} ${i + 1}`, author, name, String(i + 1), more))
const clothOf = (books: Book[], id: string) => matchSets(books).get(id)?.cloth

describe('the books of a series are a matched set', () => {
  it('has one colour, and so do books added later', () => {
    const road = run('Road', 'Ada Finch', 5)
    const sets = matchSets([...road, book('Pebble', 'Bo Marsh')])
    expect(new Set(road.map((b) => sets.get(b.id))).size).toBe(1)
    expect(sets.get('Road 1')!.ids).toHaveLength(5)
    expect(sets.has('Pebble')).toBe(false)
  })
  it('takes two to make one', () => expect(matchSets([book('Tidewater', 'Ada Finch', 'Road', '1')]).size).toBe(0))
  it('has the colour most of the covers have', () => {
    const books = [...run('Road', 'Ada Finch', 2, { spine: 'moss' }), book('Road 3', 'Ada Finch', 'Road', '3', { spine: 'rose' })]
    expect(clothOf(books, 'Road 3')).toBe('moss')
  })
  it('is all as tall, whatever each book looked like before', () => {
    const road = run('Road', 'Ada Finch', 6)
    const sets = matchSets(road)
    expect(new Set(road.map((b) => spineSize({ ...b, set: sets.get(b.id) } as BookView, 190).h)).size).toBe(1)
  })
  it('one author’s series are easy to tell apart, even when all the covers are dark', () => {
    const names = ['Road', 'Weeds', 'Tides', 'Embers', 'Lamps', 'Gulls']
    const books = names.flatMap((s) => run(s, 'Ada Finch', 3, { spine: 'ink' }))
    const cloths = names.map((s) => clothOf(books, s + ' 1')!)
    for (const [i, a] of cloths.entries()) for (const b of cloths.slice(i + 1)) expect(apart(a, b), `${a} and ${b}`).toBeGreaterThan(0.1)
  })
  it('spreads the colours before using one again', () => {
    const books = Array.from({ length: 16 }, (_, i) => run('Series ' + String.fromCharCode(65 + i), 'Writer ' + String.fromCharCode(65 + i), 2, { spine: 'night' })).flat()
    expect(new Set([...matchSets(books).values()].map((s) => s.cloth)).size).toBeGreaterThan(12)
  })
  it('keeps its colour when another series comes along', () => {
    const books = [...run('Road', 'Ada Finch', 3, { spine: 'navy' }), ...run('Tides', 'Bo Marsh', 3, { spine: 'navy' })]
    const before = ['Road 1', 'Tides 1'].map((id) => clothOf(books, id))
    const after = [...books, ...run('Aprons', 'Ada Finch', 3, { spine: 'navy' })]
    expect(['Road 1', 'Tides 1'].map((id) => clothOf(after, id))).toEqual(before)
  })
  it('wears what a reader chose, the next book of it too', () => {
    const books = run('Road', 'Ada Finch', 3, { spine: 'navy' })
    const file = { version: 1, rev: 1, name: '', libbyUrl: null, readers: [], cards: [], unmarked: [], skipped: [], readings: [], sources: [], books: books.map((b) => ({ ...b, importId: null, removedAt: null })) } as ShelfFile
    const dyed = act(file, { do: 'dress', ids: books.map((b) => b.id), spine: 'rose' }).file!.books
    expect(clothOf([...dyed, book('Road 4', 'Ada Finch', 'Road', '4', { spine: 'navy' })], 'Road 4')).toBe('rose')
    expect(dyed.map((b) => b.spine), 'and gets its own back on leaving').toEqual(['navy', 'navy', 'navy'])
    expect(Object.keys(CLOTHS)).toContain(clothOf([book('A', 'Ada Finch', 'Road', '1', { seriesSpine: 'tartan' }), book('B', 'Ada Finch', 'Road', '2')], 'A'))
  })
})

describe('a long book is a thick book', () => {
  const thick = (pages: number, shelfHeight = 190) => spineSize({ ...book('Tidewater', 'Ada Finch'), long: pages } as BookView, shelfHeight).w
  it('twice the pages, twice the spine', () => {
    for (const height of [190, 160]) for (const pages of [220, 300, 500, 700]) expect(Math.abs(thick(pages * 2, height) - thick(pages, height) * 2), `${pages} pages`).toBeLessThanOrEqual(1)
    expect(thick(400)).toBe(34)
  })
  it('the shortest can still be read, and a wrong number doesn’t fill the shelf', () => {
    expect(thick(12)).toBe(17)
    expect(thick(19000)).toBe(130)
  })
  it('one that nobody knows is as long as the rest of its series, or its author’s other books', () => {
    const books = [
      book('A', 'Ada Finch', 'Road', '1', { pages: 700 }), book('B', 'Ada Finch', 'Road', '2', { pages: 800 }), book('C', 'Ada Finch', 'Road', '3', { pages: 9000 }), book('D', 'Ada Finch', 'Road', '4'),
      book('E', 'Bo Marsh', null, null, { pages: 100 }), book('F', 'Bo Marsh', null, null, { pages: 200 }), book('G', 'Bo Marsh'), book('H', 'Bo Marsh', 'Weeds', '1'),
      book('I', 'Cy Reed'), book('J', ''), book('K', '', null, null, { pages: 50 }),
    ]
    const long = lengths(books)
    expect(['A', 'D', 'G', 'H', 'I', 'J', 'K'].map((id) => long.get(id))).toEqual([700, 800, 150, 150, 320, 320, 50])
  })
})

describe('in order', () => {
  const titles = (books: Book[]) => authorsTogether(books).map((b) => b.title)
  it('reads a number however it is written', () => expect(['3', '#3', 'Book 3', '03', '3 of 5', '2.5', '0', 'three', '', null].map(volume)).toEqual(['3', '3', '3', '3', '3', '2.5', '0', null, null, null]))
  it('goes from the first to the last, with the ones in between in between', () =>
    expect(titles(['10', '#2', 'Book 1', '2.5', '0', '3'].map((no) => book('No ' + no, 'Ada Finch', 'Road', no)))).toEqual(['No 0', 'No Book 1', 'No #2', 'No 2.5', 'No 3', 'No 10']))
  it('goes by the year where there is no number', () => {
    const y = (title: string, year: number, series: string | null = null, no: string | null = null) => book(title, 'Ada Finch', series, no, { year })
    expect(titles([y('C', 2010, 'Road'), y('Second', 2003, 'Road', '2'), y('A', 2012, 'Road'), y('First', 2001, 'Road', '1')])).toEqual(['First', 'Second', 'C', 'A'])
    expect(titles([y('Zest', 1999), y('Apple', 2005), y('Middle', 2001)]), 'a series that nobody knows is one').toEqual(['Zest', 'Middle', 'Apple'])
  })
  it('a reader’s own name for a series holds it together', () => {
    const part = (series: string, no: string, title: string): WikiPart => ({ s: { value: series }, series: { value: series }, part: { value: title }, title: { value: title }, no: { value: no } })
    const wiki = [part('A Road of Lamps and Lanterns', '1', 'Tidewater'), part('A Road of Lamps and Lanterns', '2', 'Hollow Hill'), part('A Road of Lamps and Lanterns', '3', 'Nightjar'), part('World of Wicks', '7', 'Nightjar'), part('World of Wicks', '8', 'Gutterlight')]
    const shelf = [book('Tidewater', 'Ada Finch', 'AROLAL', '1'), book('Hollow Hill', 'Ada Finch', 'AROLAL'), book('Nightjar', 'Ada Finch')]
    expect(whichSeries('Ada Finch', shelf, wiki, [])).toEqual({ 'Hollow Hill': { series: 'AROLAL', seriesNo: '2' }, Nightjar: { series: 'AROLAL', seriesNo: '3' } })
    // But the name of another series is not a name for this one.
    expect(whichSeries('Ada Finch', [book('Nightjar', 'Ada Finch', 'World of Wicks', '7'), book('Tidewater', 'Ada Finch')], wiki, [])).toEqual({ Tidewater: { series: 'A Road of Lamps and Lanterns', seriesNo: '1' } })
  })
})
