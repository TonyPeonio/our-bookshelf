import { afterEach, describe, expect, it, vi } from 'vitest'
import { sameSeries } from '../shared/match.ts'
import { findSeries, onShelf, partsQuestion, sortOut, type OlSeriesDoc, type WikiPart } from '../src/home/series.ts'

const AUTHOR = 'Ada Finch'
const ROAD = 'The Lantern Road'
const book = (title: string, series: string | null = null) => ({ title, authors: AUTHOR, series })
/** How Wikidata lists a part of a series. */
const part = (series: string, no: string | null, title: string, year?: number): WikiPart => ({
  s: { value: series }, series: { value: series }, part: { value: title }, title: { value: title }, ...(no && { no: { value: no } }), ...(year && { year: { value: String(year) } }),
})
const doc = (title: string, year?: number, more: Partial<OlSeriesDoc> = {}): OlSeriesDoc => ({ title, author_name: [AUTHOR], first_publish_year: year, cover_i: 7, language: ['eng'], ...more })
const lines = (s?: { books: { seriesNo?: string | null; title: string; main: boolean }[] }) => s?.books.map((b) => `${b.main ? '+' : '-'} ${b.seriesNo ?? '?'} ${b.title}`)

describe('putting a series together', () => {
  const wiki = [
    part(ROAD, '2', 'Hollow Hill', 2012), part(ROAD, '1', 'Tidewater', 2010), part(ROAD, '2.5', 'The Ferryman', 2013), part(ROAD, '3', 'Nightjar', 2015),
    part(ROAD, '4', 'Snowmelt'), part(ROAD, '5', 'Saltmarsh', 2999), part(ROAD, null, 'The Lantern Road Cookbook', 2018), part('Another Series', '1', 'Quillfeather', 2001),
  ]
  it('goes in order, and tells the books from the extras and the ones to come', () => {
    const { series } = sortOut(book('Tidewater'), wiki, [], [])
    expect(series.map((s) => s.name)).toEqual([ROAD])
    expect(lines(series[0])).toEqual(['+ 1 Tidewater', '+ 2 Hollow Hill', '- 2.5 The Ferryman', '+ 3 Nightjar', '- 4 Snowmelt', '- 5 Saltmarsh', '- ? The Lantern Road Cookbook'])
  })
  it('adds what each source knows to the other, without boxed sets', () => {
    const shelf = { name: 'Lantern Road Trilogy', docs: [{ doc: doc('Tidewater', 2010), no: '1' }, { doc: doc('Hollow hill', 1912), no: '2' }, { doc: doc('Lantern Road Box Set'), no: '1-3' }, { doc: doc('Evenfall', 2020), no: '6' }] }
    const [s] = sortOut(book('Tidewater'), wiki.slice(0, 2), [shelf], []).series
    expect(s.books.map((b) => [b.seriesNo, b.title, b.year, !!b.coverUrl])).toEqual([['1', 'Tidewater', 2010, true], ['2', 'Hollow Hill', 2012, true], ['6', 'Evenfall', 2020, true]])
  })
  it('takes covers from the author’s other books, but a date found there doesn’t make a book a main one', () => {
    const [s] = sortOut(book('Tidewater'), wiki, [], [doc('Snowmelt', 1999), doc('Quillfeather', 2001)]).series
    expect(s.books.find((b) => b.title === 'Snowmelt')).toMatchObject({ year: 1999, main: false })
    expect(s.books).toHaveLength(7)
  })
  it('leaves the name of the series out of the titles', () => {
    const [s] = sortOut(book('Tidewater'), [part(ROAD, '1', 'The Lantern Road: Tidewater', 2010), part(ROAD, '2', 'The Lantern Road II: Hollow Hill', 2012)], [], []).series
    expect(s.books.map((b) => b.title)).toEqual(['Tidewater', 'Hollow Hill'])
  })
  it('offers a choice only when there is one', () => {
    const saga = [...wiki.slice(0, 4), part('Lantern Road Trilogy', '1', 'Tidewater', 2010), part('Lantern Road Trilogy', '2', 'Hollow Hill', 2012)]
    expect(sortOut(book('Tidewater'), saga, [], []).series.map((s) => s.name)).toEqual([ROAD])
    const world = [...wiki.slice(0, 4), part('World of Wicks', '9', 'Tidewater', 2010), part('World of Wicks', '10', 'Gutterlight', 2011)]
    expect(sortOut(book('Tidewater'), world, [], []).series.map((s) => s.name)).toEqual([ROAD, 'World of Wicks'])
    expect(sortOut(book('Tidewater', 'World of Wicks'), world, [], []).series.map((s) => s.name)).toEqual(['World of Wicks', ROAD])
  })
  it('works one out from the titles when nobody has written it down', () => {
    const others = [doc('Goblin Accountant', 2020), doc('Goblin Accountant 2', 2021), doc('Goblin Accountant 10', 2023), doc('Goblin Accountant, Book 3', 2022), doc('Something Else', 2019)]
    const [s] = sortOut(book('Goblin Accountant: A Cosy Adventure'), [], [], others).series
    expect(lines(s)).toEqual(['+ 1 Goblin Accountant', '+ 2 Goblin Accountant 2', '+ 3 Goblin Accountant, Book 3', '+ 10 Goblin Accountant 10'])
  })
  it('knows nothing about a book that stands alone, and offers its author’s other books', () => {
    const answer = sortOut(book('Quillfeather'), [part('Another Series', '1', 'Quillfeather', 2001)], [], [doc('Quillfeather'), doc('Tidewater'), doc('Marée', 2011, { language: ['fre'] })])
    expect(answer.series).toEqual([])
    expect(answer.others.map((b) => b.title)).toEqual(['Quillfeather', 'Tidewater'])
  })
})

describe('what is on the shelf already', () => {
  const mine = (id: string, title: string, seriesNo: string | null = null, series: string | null = null) => ({ id, title, authors: AUTHOR, isbn: null, series, seriesNo })
  const list = [{ title: 'Tidewater', authors: AUTHOR, seriesNo: '1' }, { title: 'Hollow Hill', authors: AUTHOR, seriesNo: '2' }, { title: 'Nightjar', authors: AUTHOR, seriesNo: '3' }]
  it('is known by title, or by its place in the series', () => {
    expect(onShelf(list, ROAD, [mine('a', 'The Lantern Road: Tidewater'), mine('b', 'Hollow Hill: A Novel'), mine('c', 'The Goatsucker', '3', 'Lantern Road')])).toEqual(['a', 'b', 'c'])
  })
  it('isn’t confused by another way of counting', () => {
    expect(onShelf(list, ROAD, [mine('c', 'Nightjar', '1', ROAD)])).toEqual([null, null, 'c'])
    expect(onShelf(list, ROAD, [mine('x', 'Quillfeather', '1', 'Another Series')])).toEqual([null, null, null])
  })
})

it('knows a series by its name, however it is written', () => {
  expect(sameSeries('The Lantern Road', 'Lantern Road Saga')).toBe(true)
  expect(sameSeries('Lantern Road', 'Lantern Lane')).toBe(false)
  expect(sameSeries(null, null)).toBe(false)
})

describe('asking', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answering = (open: (q: string) => unknown, wiki: unknown) => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: string, init?: { body?: URLSearchParams }) => {
      const url = new URL(input)
      asked.push(url.searchParams.get('q') ?? init!.body!.get('query')!)
      const said = url.host === 'openlibrary.org' ? open(url.searchParams.get('q')!) : wiki
      return said === undefined ? new Response('', { status: 503 }) : Response.json(said)
    })
    return asked
  }
  it('finds a book by a name it has in another country', async () => {
    const shelf = [doc('The Miller of the Old Stone Bridge', 2010, { series_key: ['OL5L'], series_name: [ROAD], series_position: ['1'] }), doc('Hollow Hill', 2012, { series_key: ['OL5L'], series_name: [ROAD], series_position: ['2'] })]
    const asked = answering((q) => ({ docs: q.startsWith('author') ? [] : q.startsWith('title') ? [shelf[0]] : shelf }), { results: { bindings: [] } })
    const { series } = await findSeries(book('The Miller of the Old Stone Mill'))
    expect(lines(series[0])).toEqual(['+ 1 The Miller of the Old Stone Bridge', '+ 2 Hollow Hill'])
    expect(asked).toContain('series_key:OL5L')
    const before = asked.length
    await findSeries(book('The Miller of the Old Stone Mill'))
    expect(asked).toHaveLength(before)
  })
  it('makes do with one source, and says so when neither answers', async () => {
    answering(() => undefined, { results: { bindings: [part(ROAD, '1', 'Tidewater', 2010), part(ROAD, '2', 'Hollow Hill', 2012)] } })
    expect((await findSeries(book('Tidewater', 'one source'))).series).toHaveLength(1)
    answering(() => undefined, undefined)
    await expect(findSeries(book('Tidewater', 'no source'))).rejects.toThrow('didn’t answer')
    // It is asked again next time.
    answering(() => ({ docs: [] }), { results: { bindings: [] } })
    expect((await findSeries(book('Tidewater', 'no source'))).series).toEqual([])
  })
  it('keeps odd names from spoiling the question', () => {
    expect(partsQuestion(['Ada "Ink" Finch'])).toContain('"Ada \\"Ink\\" Finch"@en')
  })
})
