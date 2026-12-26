import { describe, expect, it } from 'vitest'
import { perhapsSeries, readSeries, readTitle } from '../shared/titles.ts'
import { act, type ShelfFile } from '../src/home/file.ts'
import { fromEditions, ownSeries, pickSeries } from '../src/home/series.ts'

const ROAD = 'The Lantern Road'

describe('titles that name their series', () => {
  it.each([
    ['Ember Falls (The Lantern Road Book 2)', '2'], ['The Lantern Road Book 1', '1'], ['The Lantern Road: Book 1', '1'], ['The Lantern Road, Book One', '1'],
    ['Ember Falls: The Lantern Road Book 2', '2'], ['Ember Falls: The Lantern Road, Book 2', '2'], ['Ember Falls - The Lantern Road Book 2', '2'], ['Ember Falls—The Lantern Road Book 2', '2'],
    ['Ember Falls: Book 2 of The Lantern Road', '2'], ['Ember Falls (Book 2 of The Lantern Road)', '2'], ['The Lantern Road Book 2: Ember Falls', '2'], ['The Lantern Road #2: Ember Falls', '2'],
    ['Ember Falls (The Lantern Road, 2)', '2'], ['Ember Falls (The Lantern Road 2)', '2'], ['Ember Falls (The Lantern Road Book Two)', '2'], ['Ember Falls (The Lantern Road Book IV)', '4'],
    ['Ember Falls (The Lantern Road Book 2) (English Edition)', '2'], ['Ember Falls: A Fantasy Romance (The Lantern Road Book 2)', '2'], ['Ember Falls, The Lantern Road Book 2', '2'],
    ['The Lantern Road, Vol. 2', '2'], ['The Lantern Road, Vol. 2: Ember Falls', '2'], ['Ember Falls (The Lantern Road #2.5)', '2.5'], ['Ember Falls (The Lantern Road, Book 2 of 5)', '2'],
    ['Ember Falls (The Lantern Road Series Book 2)', '2'], ['Ember Falls (The Lantern Road Series)', null], ['Ember Falls (The Lantern Road Series) Book Two', '2'], ['The Lantern Road Books 1-3', null],
    ['The Lantern Road: A LitRPG Adventure, Book 2', '2'], ['The Lantern Road 2: A LitRPG Adventure (Book 2 - Ember Falls)', '2'], ['The Lantern Road 2 (A LitRPG Adventure, Book 2)', '2'],
    ['THE LANTERN ROAD BOOK 2', '2'], ['Ember Falls: The Second Book in The Lantern Road', '2'], ['The Lantern Road Book 1: A LitRPG Adventure', '1'],
  ])('%s', (title, no) => expect(readTitle(title)).toMatchObject({ series: ROAD, seriesNo: no }))

  it.each([
    'Dune', 'Catch-22', 'Fahrenheit 451', 'Apollo 13', '1984', 'The Jungle Book', 'The Second Jungle Book', 'The First Book of Calamity Leek', 'Love Potion No. 9', 'Educated: A Memoir', 'Verity (A Novel)',
    'Area 51: An Uncensored History', 'The Housemaid: An Absolutely Gripping Psychological Thriller', 'The Hating Game (A Small Town Romance)', 'Book One', 'Volume 2', 'The Fifth Season', 'Beach Read: A Summer Romance',
    'Emma (Norton Critical Editions)', 'The Seven Husbands of Evelyn Hugo (Deluxe Edition)', 'The Lodger in Room 12', 'Mambo in Chinatown (2014)', 'The Last Book in the Universe', '(Untitled)', '',
  ])('%s has none', (title) => expect([readTitle(title), perhapsSeries(title)]).toEqual([null, null]))

  it('reads the names that libraries write down', () => {
    expect(['Dark Olympus, 1', 'The Dresden Files #1', 'Fae & Alchemy (#1)', 'Legends & Lattes, Book 1', 'Mistwood ; 3', 'Housemaid Series', 'Folio -- 781'].map((s) => Object.values(readSeries(s) ?? {}))).toEqual([
      ['Dark Olympus', '1'], ['The Dresden Files', '1'], ['Fae & Alchemy', '1'], ['Legends & Lattes', '1'], ['Mistwood', '3'], ['Housemaid', null], [],
    ])
  })
})

const book = (title: string, more: { series?: string | null; seriesNo?: string | null; authors?: string } = {}) =>
  ({ id: title, title, authors: 'Ada Finch', isbn: null, series: null, seriesNo: null, ...more })
const places = (...books: ReturnType<typeof book>[]) => Object.values(ownSeries(books)).map((s) => [s.series, s.seriesNo])

describe('the series on a shelf, by its titles alone', () => {
  it('gives every book its place, however each title says it', () =>
    expect(places(book('The Lantern Road'), book('Lantern Road Book 2'), book('Nightjar: The Lantern Road, Book 3'), book('Snowmelt (The Lantern Road 4)'), book('The Lantern Road 5'), book('Quillfeather'))).toEqual(
      expect.arrayContaining([[ROAD, '1'], [ROAD, '2'], [ROAD, '3'], [ROAD, '4'], [ROAD, '5']])))

  it('sees which half of the title is the series, when there are more of them', () => {
    expect(places(book('Hill Folk: The Lost Lamb, Vol. 1'), book('Hill Folk: The Long Winter, Vol. 2'))).toEqual([['Hill Folk', '1'], ['Hill Folk', '2']])
    expect(places(book('The Lost Lamb: Hill Folk, Vol. 1'), book('The Long Winter: Hill Folk, Vol. 2'))).toEqual([['Hill Folk', '1'], ['Hill Folk', '2']])
  })

  it('knows a detective by her second case', () => {
    expect(places(book('Murder at Sea (A Tilly Marsh Mystery)'), book('Murder Ashore: A Tilly Marsh Mystery'), book('Lost (A Small Town Mystery)'), book('Found (A Small Town Mystery)'))).toEqual([['Tilly Marsh', null], ['Tilly Marsh', null]])
    expect(places(book('Murder at Sea (A Tilly Marsh Mystery)'))).toEqual([])
  })

  it('uses the name the shelf already has', () => {
    expect(places(book('Tidewater', { series: 'Lantern Road', seriesNo: '1' }), book('Ember Falls (The Lantern Road Book 2)'))).toEqual([['Lantern Road', '2']])
    expect(places(book('Tidewater (The Lantern Road Book 1)', { series: 'TLR', seriesNo: '1' }), book('Ember Falls (The Lantern Road Book 2)'))).toEqual([['TLR', '2']])
  })

  it('leaves alone what a reader wrote down or took out', () => {
    expect(places(book('Ember Falls (The Lantern Road Book 2)', { series: '' }), book('Nightjar (The Lantern Road Book 3)', { series: ROAD, seriesNo: '' }), book('Snowmelt (The Lantern Road Book 4)', { series: 'My own' }), book('Saltmarsh (The Lantern Road Book 5)', { series: ROAD, seriesNo: '9' }))).toEqual([])
    expect(places(book('Nightjar (The Lantern Road Book 3)', { series: ROAD }))).toEqual([[ROAD, '3']])
  })

  it('has nothing more to say once it is saved', () => {
    const books = [book('The Lantern Road'), book('The Lantern Road 2'), book('Nightjar (A Lantern Road Novel)'), book('Apollo 13'), book('Ember Falls: The Lantern Road Book 3'), book('Beowulf', { authors: '' })]
    const file = { version: 1, rev: 1, name: '', libbyUrl: null, readers: [], cards: [], unmarked: [], skipped: [], readings: [], sources: [], books: books.map((b) => ({ ...b, importId: null, removedAt: null })) } as unknown as ShelfFile
    const after = act(file, { do: 'inSeries', of: ownSeries(books) }).file!
    expect(after.books.map((b) => b.seriesNo)).toEqual(['1', '2', null, null, '3', null])
    expect(after.books[2].series).toBe(ROAD)
    expect(ownSeries(after.books)).toEqual({})
  })
})

describe('the series that the editions of a book mention', () => {
  const eng = [{ key: '/languages/eng' }]
  it('is the one that most of them agree on', () => {
    expect(fromEditions([
      { title: 'Ember Falls', series: ['The Lantern Road'], languages: eng }, { title: 'Ember Falls', series: ['Lantern Road, 2', 'Lantern Road'] }, { title: 'Ember Falls: The Lantern Road Book 2' },
      { title: 'Glutfall', series: ['Die Laternenstraße ; 7'], languages: [{ key: '/languages/ger' }] },
    ])).toEqual([{ name: expect.stringMatching(/Lantern Road$/), no: '2' }])
  })
  it('is not a row of a publisher’s own', () => {
    const plain = Array.from({ length: 30 }, () => ({ title: 'Old Tale' }))
    expect(fromEditions([...plain, { title: 'Old Tale', series: ['Penguin Classics'] }, { title: 'Old Tale', series: ['Yes you can !'] }, { title: 'Old Tale', series: ['Quill House'], publishers: ['Quill House'] }])).toEqual([])
  })
  it('goes by the name on the shelf when they know more than one', () => {
    const said = [{ name: 'Nightborn', no: '2' }, { name: 'The Crowns', no: null }]
    expect(pickSeries(book('Ashes'), said, [])).toEqual({ Ashes: { series: 'Nightborn', seriesNo: '2' } })
    expect(pickSeries(book('Ashes'), said, [book('Wings', { series: 'Crowns', seriesNo: '1' })])).toEqual({ Ashes: { series: 'Crowns', seriesNo: null } })
    expect(pickSeries(book('Ashes', { series: 'Nightborn' }), said, [])).toEqual({ Ashes: { series: 'Nightborn', seriesNo: '2' } })
    expect(pickSeries(book('Ashes'), [], [])).toEqual({})
  })
})
