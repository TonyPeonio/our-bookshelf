import { describe, expect, it } from 'vitest'
import type { Reading } from '../shared/types.ts'
import { answers, firstAuthor, question, spellings } from '../src/home/authors.ts'
import { whenRead, whenWritten, whoseBooks } from '../src/looking/times.ts'
import type { BookView } from '../src/store.ts'

const book = (id: string, by: Record<number, Partial<Reading>>, year: number | null = null) =>
  ({ id, title: id, year, by: Object.fromEntries(Object.entries(by).map(([r, x]) => [r, { status: 'read', finishedOn: null, ...x }])) }) as unknown as BookView
const BOOKS = [
  book('emma', { 1: { finishedOn: '2025-01-20' }, 2: { finishedOn: '2025-01-05' } }, 1815),
  book('dune', { 1: { finishedOn: '2025-03-02' }, 2: { finishedOn: '2024-12-31' } }, 1965),
  book('circe', { 2: { finishedOn: '2024' } }, 2018),
  book('babel', { 1: {} }, 2022),
  book('wish', { 1: { status: 'want' } }),
]
const ids = (t: ReturnType<typeof whenRead>) => t.chapters.map((c) => [c.label, c.count, c.rows.map((r) => [r.label, r.entries.map((e) => e.book.id + e.by.join(''))])])

describe('when we read them', () => {
  it('goes back month by month', () =>
    expect(ids(whenRead(BOOKS, 'all'))).toEqual([
      ['2025', 2, [['March', ['dune1']], ['January', ['emma12']]]],
      ['2024', 2, [['December', ['dune2']], ['Some time', ['circe2']]]],
    ]))
  it('keeps count of months, quiet ones too', () => {
    const t = whenRead(BOOKS, 'all')
    expect(t.bars.map((b) => [b.label, b.count, b.tick])).toEqual([['December 2024', 1, '2024'], ['January 2025', 1, '2025'], ['February 2025', 0, undefined], ['March 2025', 1, undefined]])
    expect([t.count, t.undated.map((b) => b.id)]).toEqual([3, ['babel']])
  })
  it('can be about one reader', () => expect(ids(whenRead(BOOKS, '2')).flatMap((c) => c[2] as unknown[])).toEqual([['January', ['emma2']], ['December', ['dune2']], ['Some time', ['circe2']]]))
  it('is empty before anything is read', () => expect(whenRead([], 'all')).toEqual({ chapters: [], bars: [], undated: [], count: 0 }))
})

describe('when they were written', () => {
  it('goes back by century and decade', () => {
    const t = whenWritten(BOOKS, 'all')
    expect(ids(t)).toEqual([
      ['21st century', 2, [['2020s', ['babel1']], ['2010s', ['circe2']]]], ['20th century', 1, [['1960s', ['dune12']]]], ['19th century', 1, [['1810s', ['emma12']]]],
    ])
    expect(t.bars).toHaveLength(22)
    expect(t.bars.filter((b) => b.tick).map((b) => b.tick)).toEqual(['1810', '1850', '1900', '1950', '2000'])
    expect(t.undated.map((b) => b.id)).toEqual(['wish'])
  })
  it('counts only what a reader has read', () => expect(whoseBooks(BOOKS, '1').map((b) => b.id)).toEqual(['emma', 'dune', 'babel']))
})

describe('where authors are from', () => {
  const row = (name: string, who: string, known: number, writes: number, citizen = '', born = '') =>
    Object.fromEntries(Object.entries({ name, who, known: String(known), writes: String(writes), citizen, born }).map(([k, value]) => [k, { value }]))
  it('asks for a name the way it is filed', () => {
    expect(spellings('J.R.R. Tolkien')).toEqual(['J.R.R. Tolkien', 'J. R. R. Tolkien'])
    expect(spellings('Ursula K Le Guin')).toContain('Ursula K. Le Guin')
    expect(spellings('Jane Austen')).toEqual(['Jane Austen'])
    expect(firstAuthor('Terry Pratchett, Neil Gaiman')).toBe('Terry Pratchett')
    expect(question(['A "B" C'])).toContain('"A \\"B\\" C"@en')
  })
  it('believes the best known writer of that name', () => {
    const found = answers(['Lou Tan', 'J.R. Marsh', 'Ines Calder', 'Sam Smith', 'Odile Roe', 'Nobody'], [
      row('Lou Tan', 'Q1', 3, 1, 'CA'), row('Lou Tan', 'Q2', 40, 1, 'US', 'CN'), row('Lou Tan', 'Q3', 90, 0, 'AU'),
      row('J. R. Marsh', 'Q4', 5, 1, '', 'GB'), row('Ines Calder', 'Q5', 5, 1, 'GB JP', 'JP'),
      row('Sam Smith', 'Q6', 9, 0, 'GB'), row('Sam Smith', 'Q7', 8, 0, 'US'), row('Odile Roe', 'Q8', 1, 0, 'FR'),
    ])
    expect([...found]).toEqual([['Lou Tan', 'US'], ['J.R. Marsh', 'GB'], ['Ines Calder', 'JP'], ['Odile Roe', 'FR']])
  })
})
