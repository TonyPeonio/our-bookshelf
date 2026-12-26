import { describe, expect, it } from 'vitest'
import { GENRES, genreInTitle, tidyGenre } from '../shared/genre.ts'
import type { Status } from '../shared/types.ts'
import { act, pack, unpack, type Change, type ShelfFile } from '../src/home/file.ts'
import { ownGenres, readBefore } from '../src/home/own.ts'
import { ownSeries } from '../src/home/series.ts'

const run = (changes: Change[], from: ShelfFile | null = null) => changes.reduce((f, c) => act(f, c).file, from)!
const setUp: Change = { do: 'setUp', name: 'Shelf', readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'honey', charm: 'moon' }] }
const add = (title: string, more: object = {}, authors = 'Ada Finch'): Change =>
  ({ do: 'add', id: title, at: 1, by: 1, book: { title, authors, ...more }, home: false, readBy: [] })
const reading = (id: string, status: Status | null, reader: 1 | 2 = 1): Change =>
  ({ do: 'reading', id, reader, fields: status && { status, startedOn: null, finishedOn: null, rating: null, note: null, times: null } })
const genres = (f: ShelfFile) => Object.fromEntries(f.books.map((b) => [b.title, b.genre]))

describe('genres', () => {
  it('one genre has one name, however it was typed', () => {
    expect(['Young Adult', 'YA', 'Mystery', 'Thriller', 'Sci-Fi', 'sci fi', 'lit-rpg', 'Biography', "childrens"].map(tidyGenre)).toEqual([
      'Young adult', 'Young adult', 'Mystery & thrillers', 'Mystery & thrillers', 'Science fiction', 'Science fiction', 'LitRPG', 'Memoir & biography', "Children's",
    ])
    expect(tidyGenre(' Sea shanties ')).toBe('Sea shanties')
    expect(tidyGenre('')).toBeNull()
    for (const g of Object.values(GENRES).flat()) expect(tidyGenre(g)).toBe(g)
  })

  it('some titles say what they are', () => {
    expect(genreInTitle('Goblin Accountant: A LitRPG Adventure (Book 2)')).toBe('LitRPG')
    expect(genreInTitle('The Quiet Mage: A Progression Fantasy Epic')).toBe('Fantasy')
    expect(genreInTitle('Far Harbour (A Space Opera)')).toBe('Science fiction')
    expect(genreInTitle('Emma')).toBeNull()
  })

  it('a new book takes after its series, and after its author when nobody knows better', () => {
    const road = { series: 'The Lantern Road' }
    let f = run([
      setUp, add('Tidewater', { ...road, seriesNo: '1', genre: 'fantasy' }), add('Hollow Hill', { ...road, seriesNo: '2' }), add('Quillfeather', { genre: 'Romance' }),
      add('Shingle', { genre: 'Horror' }, 'Bo Marsh'), add('Pebble', { genre: 'Horror' }, 'Bo Marsh'), add('Driftwood', {}, 'Bo Marsh'), add('Kelp', {}, 'Bo Marsh'), add('Alone', {}, 'Cy Reed'),
    ])
    expect(genres(f).Tidewater).toBe('Fantasy')
    f = run([{ do: 'found', id: 'Driftwood', at: 5, more: null }], f)
    expect(ownGenres(f.books)).toEqual({ 'Hollow Hill': 'Fantasy', Driftwood: 'Horror' })
  })

  it('a genre you took out stays out, and one you chose counts for the whole series', () => {
    const f = run([setUp, add('One', { series: 'S', genre: 'Fantasy' }), add('Two', { series: 'S' }), add('Three', { series: 'S' }), { do: 'edit', id: 'Two', edit: { genre: '' } }])
    expect(ownGenres(f.books)).toEqual({ Three: 'Fantasy' })
    const filled = run([{ do: 'genres', of: { One: 'Poetry', Two: 'Poetry', Three: 'Poetry' } }], f)
    expect(genres(filled)).toEqual({ One: 'Fantasy', Two: '', Three: 'Poetry' })
    const chosen = run([{ do: 'genres', of: { One: 'Romance', Two: 'Romance' }, chosen: true }], f)
    expect(genres(unpack(pack(chosen)))).toEqual({ One: 'Romance', Two: 'Romance', Three: null })
  })
})

describe('the books before the last one you read', () => {
  const five = ['1', '2', '2.5', '3', '4', '5'].map((seriesNo) => add('Road ' + seriesNo, { series: 'The Lantern Road', seriesNo }))
  const before = (more: Change[], reader: 1 | 2 = 1) => readBefore(run([setUp, ...five, ...more]), reader)

  it('having read the second to the fourth means the first too, but not the fifth', () => {
    expect(before([reading('Road 2', 'read'), reading('Road 3', 'read'), reading('Road 4', 'read')])).toEqual(['Road 1'])
    expect(before([reading('Road 4', 'read')])).toEqual(['Road 1', 'Road 2', 'Road 3'])
    expect(before([reading('Road 1', 'read')])).toEqual([])
    expect(before([reading('Road 4', 'want')])).toEqual([])
  })

  it('is about one reader, and leaves alone what they said themselves', () => {
    const read = [reading('Road 4', 'read'), reading('Road 1', 'want'), reading('Road 3', 'stopped')]
    expect(before(read)).toEqual(['Road 2'])
    expect(before(read, 2)).toEqual([])
  })

  it('a mark you took away doesn’t come back', () => {
    const f = run([setUp, ...five, reading('Road 3', 'read'), { do: 'earlier', reader: 1, ids: ['Road 1', 'Road 2', 'Road 4'] }])
    expect(f.readings.map((r) => r.bookId).sort()).toEqual(['Road 1', 'Road 2', 'Road 3'])
    const undone = run([reading('Road 1', null)], f)
    expect(readBefore(undone, 1)).toEqual([])
    expect(run([{ do: 'earlier', reader: 1, ids: ['Road 1'] }], undone).readings).toHaveLength(2)
  })

  it('a book that was taken off, or a series of somebody else’s with the same name, doesn’t count', () => {
    expect(before([reading('Road 4', 'read'), { do: 'remove', id: 'Road 1', at: 5 }])).toEqual(['Road 2', 'Road 3'])
    expect(before([reading('Road 1', 'read'), add('Other 1', { series: 'The Lantern Road', seriesNo: '1' }, 'Bo Marsh'), add('Other 2', { series: 'The Lantern Road', seriesNo: '2' }, 'Bo Marsh'), reading('Other 2', 'read')])).toEqual(['Other 1'])
  })
})

it('three titles that begin the same way are a series, and two are not', () => {
  const book = (title: string, series: string | null = null) => ({ id: title, title, authors: 'Ada Finch', isbn: null, series, seriesNo: null })
  const [a, b, c] = ['Lantern Online: Ember', 'Lantern Online: Ash', 'Lantern Online: Smoke'].map((t) => book(t))
  expect(Object.values(ownSeries([a, b, c, book('Ember: A Life')])).map((s) => s.series)).toEqual(['Lantern Online', 'Lantern Online', 'Lantern Online'])
  expect(ownSeries([a, b])).toEqual({})
  expect(ownSeries([a, b, { ...c, series: '' }])).toEqual({})
})
