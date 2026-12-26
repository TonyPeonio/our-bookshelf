import { describe, expect, it } from 'vitest'
import { parseCsv } from '../shared/csv.ts'
import { isGoodreads, parseGoodreads, toGoodreads, type Outgoing } from '../shared/goodreads.ts'
import type { ImportItem, ReadingFields } from '../shared/types.ts'
import { act, leaveUnmarked, type Change, type ShelfFile } from '../src/home/file.ts'
import { matchIsbns } from '../src/home/isbns.ts'

const HEAD = 'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies'
const file = (...rows: string[]) => parseCsv([HEAD, ...rows].join('\n') + '\n')
const TIDE = '11,"Tidewater (The Lantern Road, #1)",Ada  Finch,"Finch, Ada",Some Narrator,"=""0306406152""","=""9780306406157""",4,4.52,Reed,Paperback,300,2012,2010,2024/06/14,2024/05/01,"fantasy, favourites","fantasy (#3), favourites (#1)",read,"Good, ""slow""<br/>and &amp; <i>sad</i>",,,2,1'

describe('a list from Goodreads', () => {
  it('brings the book, the stars, the review and how often it was read', () => {
    const [one] = parseGoodreads(file(TIDE), 1)
    expect(one).toEqual({
      kind: 'goodreads', externalId: '11', url: 'https://www.goodreads.com/book/show/11', title: 'Tidewater', authors: 'Ada Finch', series: 'The Lantern Road', seriesNo: '1',
      isbn: '9780306406157', pages: 300, year: 2010, genre: 'Fantasy', readers: [1], status: 'read', finishedOn: '2024-06-14', rating: 8, note: 'Good, "slow"\nand & sad', times: 2, atHome: true,
    })
  })

  it('knows its shelves, and the ones that people make for themselves', () => {
    const on = (shelf: string, day = '', count = 0) => parseGoodreads(file(`1,Emma,Jane Austen,,,"=""""","=""""",0,4,,,,,,${day},2024/01/01,${shelf},,${shelf},,,,${count},0`), 2)[0]
    expect(['read', 'currently-reading', 'to-read', 'did-not-finish', 'owned'].map((s) => on(s).status)).toEqual(['read', 'reading', 'want', 'stopped', null])
    expect(on('re-reads', '2023/02/01', 1)).toMatchObject({ status: 'read', finishedOn: '2023-02-01', rating: null, isbn: null, readers: [2], times: null })
  })

  it('a boxed set isn’t the first book', () => {
    expect(parseGoodreads(file('1,"The Lantern Road Boxed Set (The Lantern Road, #1-3)",Ada Finch' + ','.repeat(21)), 1)[0]).toMatchObject({ series: 'The Lantern Road', seriesNo: null })
  })

  it('other lists are turned away', () => {
    expect(isGoodreads([['Title', 'Author'], ['Emma', 'Jane Austen']])).toBe(false)
    expect(() => parseGoodreads([['Title'], ['Emma']], 1)).toThrow('isn’t a list from Goodreads')
    expect(() => parseGoodreads([], 1)).toThrow()
  })

  it('adds to what is on the shelf without writing over it, and what you took away stays away', () => {
    const run = (changes: Change[], from: ShelfFile | null = null) => changes.reduce((f, c) => act(f, c).file, from)!
    const mine: ReadingFields = { status: 'read', startedOn: null, finishedOn: null, rating: 10, note: null, times: null }
    const bring = (items: ImportItem[], id: string): Change => ({ do: 'import', id, at: 9, by: 1, items })
    let f = run([
      { do: 'setUp', name: 'Shelf', readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'honey', charm: 'moon' }] },
      { do: 'add', id: 'tide', at: 1, by: 1, book: { title: 'Tidewater', authors: 'Ada Finch' }, home: false, readBy: [] },
      { do: 'reading', id: 'tide', reader: 1, fields: mine },
      bring(parseGoodreads(file(TIDE), 1), 'a'),
    ])
    expect(f.books).toHaveLength(1)
    expect(f.readings).toEqual([expect.objectContaining({ rating: 10, finishedOn: '2024-06-14', times: 2 })])
    f = run([{ do: 'reading', id: 'tide', reader: 1, fields: null }], f)
    const changed = parseGoodreads(file(TIDE.replace(',4,4.52', ',5,4.52')), 1)
    expect(run([bring(leaveUnmarked(f, changed), 'b')], f).readings).toEqual([])
  })
})

describe('a list for Goodreads', () => {
  const book = (more: Partial<Outgoing['book']> = {}): Outgoing['book'] => ({ id: 'x', title: 'Tidewater, or: "Home"', authors: 'Ada Finch, Bo Marsh', pages: 300, year: 2010, addedAt: Date.UTC(2024, 4, 1), ...more })
  const reading = (more: Partial<ReadingFields> = {}): ReadingFields => ({ status: 'read', startedOn: null, finishedOn: '2024-06-14', rating: 7, note: 'Slow & sad\n<3', times: 2, ...more })
  const rows = (...list: Outgoing[]) => {
    const [head, ...rest] = parseCsv(toGoodreads(list))
    return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])))
  }

  it('says everything in Goodreads’ own words', () => {
    expect(rows({ book: book(), reading: reading(), number: '9780306406157' })[0]).toMatchObject({
      Title: 'Tidewater, or: "Home"', Author: 'Ada Finch', ISBN: '9780306406157', 'My Rating': '4', 'Date Read': '2024/06/14', 'Date Added': '2024/05/01',
      Bookshelves: 'read', 'Exclusive Shelf': 'read', 'My Review': 'Slow &amp; sad<br/>&lt;3', 'Read Count': '2', 'Original Publication Year': '2010',
    })
  })

  it('doesn’t make up a day, stars or a number', () => {
    expect(rows({ book: book({ pages: null, year: null }), reading: reading({ status: 'want', finishedOn: null, rating: null, note: null, times: null }), number: null })[0]).toMatchObject({
      ISBN: '', 'My Rating': '0', 'Date Read': '', Bookshelves: 'to-read', 'Exclusive Shelf': 'to-read', 'My Review': '', 'Number of Pages': '', 'Read Count': '0',
    })
    expect(rows({ book: book(), reading: reading({ finishedOn: '2024' }), number: null })[0]['Date Read']).toBe('')
  })

  it('finds an ISBN of the same book by the same author, English ones first', () => {
    const books = [{ id: 'a', title: 'Tidewater: The Lantern Road Book 1', authors: 'Ada Finch' }, { id: 'b', title: 'Hollow Hill', authors: 'Ada Finch' }, { id: 'c', title: 'Pebble', authors: 'Bo Marsh' }]
    expect(matchIsbns(books, [
      { title: 'Tidewater', author_name: ['Ada Finch'], isbn: ['9783161484100', '9780306406157'] },
      { title: 'Hollow Hill', author_name: ['Someone Else'], isbn: ['9780142410349'] },
      { title: 'Pebble', author_name: ['Some Artist', 'Bo Marsh'], isbn: ['0142410349'] },
      { title: 'Hollow Hill', author_name: ['Ada Finch'] },
    ])).toEqual({ a: '9780306406157', c: '9780142410349' })
  })
})
