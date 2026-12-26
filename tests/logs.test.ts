import { describe, expect, it } from 'vitest'
import { countryCode, countryName } from '../shared/countries.ts'
import { guessMapping, logToItems, openLog, readLogs, type Cell } from '../shared/log.ts'
import type { ImportItem, Reader } from '../shared/types.ts'
import { act, type ShelfFile } from '../src/home/file.ts'

// The many ways people really keep a book log.
const readers: Reader[] = [{ id: 1, name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { id: 2, name: 'Rowan', ribbon: 'honey', charm: 'moon' }]
const read = (rows: Cell[][], name = 'Sheet1') => {
  const sheets = readLogs({ name, rows })
  return logToItems(sheets, guessMapping(sheets, ['Wren', 'Rowan']), { readers, reader: 1, fallback: 'read' })
}
const brief = (rows: Cell[][], name?: string) => read(rows, name).map((i) => [i.title, i.authors, i.readers.join(), i.status, i.finishedOn, i.rating])

describe('a log with no headings', () => {
  it('has the title first', () =>
    expect(brief([['My reading 2025'], ['Emma', 'Jane Austen', 5], ['Dune', 'Frank Herbert', 4], ['Persuasion', 'Jane Austen', 5]])).toEqual([
      ['Emma', 'Jane Austen', '1', 'read', null, 10], ['Dune', 'Frank Herbert', '1', 'read', null, 8], ['Persuasion', 'Jane Austen', '1', 'read', null, 10],
    ]))
  it('has the author first', () =>
    expect(brief([['Jane Austen', 'Pride and Prejudice', new Date(Date.UTC(2025, 0, 5))], ['Frank Herbert', 'Children of Dune', new Date(Date.UTC(2025, 1, 5))]])).toEqual([
      ['Pride and Prejudice', 'Jane Austen', '1', 'read', '2025-01-05', null], ['Children of Dune', 'Frank Herbert', '1', 'read', '2025-02-05', null],
    ]))
  it('is one plain column', () => expect(read([['Emma'], ['Stand by Me'], ['The Hobbit']]).map((i) => i.title)).toEqual(['Emma', 'Stand by Me', 'The Hobbit']))
  it('has title and author in one cell', () =>
    expect(brief([['Emma by Jane Austen'], ['The Hobbit - J.R.R. Tolkien']]).map((r) => r.slice(0, 2))).toEqual([['Emma', 'Jane Austen'], ['The Hobbit', 'J.R.R. Tolkien']]))
})

describe('a log where the books of a series share a title', () => {
  const rows = [['Title', 'Author', 'Series', 'Book #', 'Finished'], ['Dungeon Fern', 'Ada Finch', 'Dungeon Fern', 1, '2024-01-05'], ['Dungeon Fern', 'Ada Finch', 'Dungeon Fern', 2, '2024-02-05'], ['Dungeon Fern (Book 3)', 'Ada Finch', '', '', '2024-03-05'], ['Dungeon Fern', 'Ada Finch', 'Dungeon Fern', 2, '2024-09-05']]
  it('has all of them, and knows a second reading from a second book', () => {
    const items = read(rows)
    expect(items.map((i) => [i.finishedOn, i.times])).toEqual([['2024-01-05', undefined], ['2024-09-05', 2], ['2024-03-05', undefined]])
    expect(new Set(items.map((i) => i.externalId)).size).toBe(3)
    // The first is known by the same name as ever.
    expect(items[0].externalId).toBe(read([['Title', 'Author'], ['Dungeon Fern', 'Ada Finch']])[0].externalId)
  })
})

describe('a log with a column for each reader', () => {
  it('has ticks', () =>
    expect(brief([['Title', 'Author', 'Wren', 'Rowan'], ['Emma', 'Jane Austen', 'x', ''], ['Dune', 'Frank Herbert', 'x', 'x'], ['Circe', 'Madeline Miller', 'no', '']]).map((r) => [r[0], r[2], r[3]])).toEqual([
      ['Emma', '1', 'read'], ['Dune', '1', 'read'], ['Dune', '2', 'read'], ['Circe', '1', null],
    ]))
  it('has ratings, with the date belonging to the owner of the log', () =>
    expect(brief([['Book', 'Author', 'Date', "Wren's rating", "Rowan's rating"], ['Emma', 'Jane Austen', '2025-05-01', 5, 3.5], ['Dune', 'Frank Herbert', '', '', 4]])).toEqual([
      ['Emma', 'Jane Austen', '1', 'read', '2025-05-01', 10], ['Emma', 'Jane Austen', '2', 'read', null, 7], ['Dune', 'Frank Herbert', '2', 'read', null, 8],
    ]))
  it('has 1 for yes, which is not a one-star review', () =>
    expect(brief([['Title', 'Wren', 'Rowan'], ['Emma', 1, 0], ['Dune', 1, 1]]).map((r) => [r[0], r[2], r[5]])).toEqual([['Emma', '1', null], ['Dune', '1', null], ['Dune', '2', null]]))
})

describe('columns that say something else than they seem', () => {
  it('knows giving up from finishing', () =>
    expect(brief([['Title', 'Author', 'End Date', "Didn't finish"], ['Emma', 'Jane Austen', '', 'p. 130'], ['Dune', 'Frank Herbert', '15/02/2025', '']]).map((r) => r[3])).toEqual(['stopped', 'read']))
  it('reads where a book came from out of an "Own" column', () =>
    expect(read([['Title', 'Author', 'Library/Own/KU'], ['Emma', 'Jane Austen', 'Library'], ['Dune', 'Frank Herbert', 'Own']]).map((i) => [i.format, i.atHome])).toEqual([['Library', false], ['Own', true]]))
  it('reads stars and months', () =>
    expect(brief([['Title', 'Month', 'Stars'], ['Emma', 'January', '★★★★☆'], ['Dune', 'Feb', '★★★½']], '2025').map((r) => r.slice(4))).toEqual([['2025-01', 8], ['2025-02', 7]]))
})

describe('a log with a second list beside it', () => {
  const on = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d))
  const _ = null
  // Groups of headings, the author under "Name", a number under "Series", and books to read on the far right.
  const GROUPS = [_, 'Timing', _, 'Book Details', _, _, _, 'Author Details', _, 'Release Details', _, _, _, _, _, 'Series', _, 'TBR']
  const HEADS = [_, 'Start Date', 'End Date', 'Book Title', 'Feelings', 'Rating', _, 'Name', 'Country', 'Publish Year', 'Format', 'Acquisition', 'Series', 'Series Name', _, 'Series Name', 'Length', 'Title', 'Author', 'Frrom', 'Date Added', _]
  const ROWS: Cell[][] = [
    [_, on(2024, 1, 2), on(2024, 1, 9), 'The Lamplighter', 'Love', 4.5, _, 'Odile Marsh', 'America', 2019, 'Audiobook', 'Libby', 1, 'Harbour Tales', _, 'Harbour Tales', 3, 'Saltwater Clocks', 'Ines Calder', 'Friends', on(2024, 2, 1), false],
    [_, on(2024, 1, 12), on(2024, 2, 3), 'Fernhollow', 'Like', 3, _, 'Piotr Zielony', 'Czech Republic', 1968, 'Audiobook', 'Purchased', 'No', _, _, _, _, 'Fernhollow', 'Piotr Zielony', 'Booktok', on(2024, 1, 1), true],
    [_, on(2024, 2, 10), on(2024, 2, 12), 'A Map of Rooms', 'DNF', _, _, 'June Abara', 'England', 2001, _, 'Gift', 'No', _, _, _, _, 'The Lamplighter: A Novel', 'Odile Marsh', 'Family', on(2024, 1, 1), false],
    [_, on(2024, 3, 1), _, 'The Ninth Bridge', 'Indifferent', _, _, 'Tomas Rell', 'Narnia', 2020, 'Audiobook', 'Libby', 2, 'Bridges', _, _, _, 'The Ninth Bridge', 'Tomas Rell', 'Friends', on(2024, 1, 1), false],
    [_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, 'Emberwick', 'Lou Tan', 'Film', on(2024, 1, 1), false],
    ...Array.from({ length: 40 }, () => [...Array(21).fill(_), false] as Cell[]),
  ]
  const SUMS: Cell[][] = [['Places', 'Format', 'Name', _], ['America', 'Audiobook', _, true], ['England', 'Paperback', _, false]]
  const { lists: sheets, mapping } = openLog([{ name: 'Bookshelf', rows: [GROUPS, HEADS, ...ROWS] }, { name: 'Background', rows: SUMS }], ['Wren', 'Rowan'])
  const items = logToItems(sheets, mapping, { readers, reader: 2, fallback: 'read' })
  const book = (t: string) => items.find((i) => i.title === t)!

  it('finds both lists, and leaves the sums alone', () => expect(sheets.map((s) => [s.name, s.headers.length, s.rows.length])).toEqual([['Bookshelf', 17, 4], ['TBR', 5, 5]]))
  it('knows whose name is under "Name"', () =>
    expect(items.map((i) => [i.title, i.authors, i.status])).toEqual([
      ['The Lamplighter', 'Odile Marsh', 'read'], ['Fernhollow', 'Piotr Zielony', 'read'], ['A Map of Rooms', 'June Abara', 'stopped'], ['The Ninth Bridge', 'Tomas Rell', 'reading'],
      ['Saltwater Clocks', 'Ines Calder', 'want'], ['Emberwick', 'Lou Tan', 'want'],
    ]))
  it('tells the number in a series from its name', () =>
    expect(items.slice(0, 4).map((i) => [i.series, i.seriesNo])).toEqual([['Harbour Tales', '1'], [null, null], [null, null], ['Bridges', '2']]))
  it('knows where authors are from', () => expect(items.slice(0, 4).map((i) => i.country)).toEqual(['US', 'CZ', 'GB', null]))
  it('believes the ticks beside the books to read', () => {
    const more = readLogs({ name: 'Bookshelf', rows: [GROUPS, HEADS, ...ROWS, [...Array(17).fill(_), 'Quiet Orchard', 'Lou Tan', 'Film', on(2024, 1, 1), true]] })
    expect(logToItems(more, guessMapping(more), { readers, reader: 2, fallback: 'read' }).slice(4).map((i) => [i.title, i.status])).toEqual([['Saltwater Clocks', 'want'], ['Emberwick', 'want'], ['Quiet Orchard', 'read']])
  })
  it('says how it was read, and doesn’t look for an audiobook on the shelf', () =>
    expect(['The Lamplighter', 'Fernhollow', 'A Map of Rooms'].map((t) => [book(t).format, book(t).atHome])).toEqual([['Audiobook, Libby', false], ['Audiobook, Purchased', false], ['Gift', true]]))

  it('puts right what an older reading of the same log got wrong', () => {
    const setUp = act(null, { do: 'setUp', name: 'Shelf', readers }).file
    const wrong = items.filter((i) => i.status !== 'want').map((i, n): ImportItem => ({ ...i, authors: ['Ines Calder', 'Piotr Zielony', 'Odile Marsh', 'Tomas Rell'][n], series: '1', seriesNo: null, country: null, externalId: 'old' + n }))
    let file = act(setUp, { do: 'import', id: 'one', at: 1, by: 1, items: wrong }).file!
    const old = file.books.find((b) => b.title === 'The Lamplighter')!
    file = act(file, { do: 'found', id: old.id, at: 2, more: { title: '', authors: '', coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg' } }).file!
    // Libby knew one of them properly, so that one is on the shelf twice.
    file = act(file, { do: 'import', id: 'two', at: 3, by: 1, items: [{ kind: 'libby', externalId: 'L1', title: 'A Map of Rooms', authors: 'June Abara', readers: [2] }] }).file!
    expect(file.books.filter((b) => b.title === 'A Map of Rooms')).toHaveLength(2)

    const { file: after, out } = act(file, { do: 'import', id: 'three', at: 4, by: 1, items })
    const shown = (after as ShelfFile).books.filter((b) => !b.removedAt)
    expect(out).toEqual({ add: 2, update: 4, same: 0, leave: 0 })
    expect(shown.map((b) => [b.title, b.authors]).sort()).toEqual(items.map((i) => [i.title, i.authors]).sort())
    expect(shown.find((b) => b.id === old.id)).toMatchObject({ authors: 'Odile Marsh', series: 'Harbour Tales', seriesNo: '1', country: 'US', coverUrl: null, lookedUpAt: null })
    expect(act(after, { do: 'import', id: 'four', at: 5, by: 1, items }).out).toEqual({ add: 0, update: 0, same: 6, leave: 0 })
  })
})

it('untangles names written the other way round', () =>
  expect(brief([['Title', 'Author'], ...['Austen, Jane', 'Le Guin, Ursula K.', 'Neil Gaiman, Terry Pratchett', 'Peña Solís, Marta', 'Lou Tan, More', 'June Abara'].map((a, i) => ['Book ' + i, a])]).map((r) => r[1])).toEqual(
    ['Jane Austen', 'Ursula K. Le Guin', 'Neil Gaiman, Terry Pratchett', 'Marta Peña Solís', 'Lou Tan', 'June Abara'],
  ))

describe('countries', () => {
  it('are known by many names', () =>
    expect(['America', 'U.S.A.', 'uk', 'Wales', 'The Netherlands', 'Nigeria / USA', 'British-American', 'Guinea-Bissau', 'St. Lucia', 'Türkiye', 'Narnia', ''].map(countryCode)).toEqual(
      ['US', 'US', 'GB', 'GB', 'NL', 'NG', 'GB', 'GW', 'LC', 'TR', null, null],
    ))
  it('have friendly names', () => expect(['US', 'CZ', 'HK'].map(countryName)).toEqual(['United States', 'Czechia', 'Hong Kong']))
  it('fill in only what is missing', () => {
    const add = (id: string, country: string | null) => ({ do: 'add' as const, id, at: 1, by: null, book: { title: id, authors: 'A B', country }, home: false, readBy: [] })
    const start = [add('one', null), add('two', 'FR')].reduce((f, c) => act(f, c).file, act(null, { do: 'setUp', name: '', readers }).file)
    expect(act(start, { do: 'countries', of: { one: 'JP', two: 'JP', gone: 'JP' } }).file!.books.map((b) => b.country)).toEqual(['JP', 'FR'])
  })
})
