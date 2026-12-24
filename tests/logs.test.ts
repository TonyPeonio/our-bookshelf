import { describe, expect, it } from 'vitest'
import { guessMapping, logToItems, readLog, type Cell, type LogSheet } from '../shared/log.ts'
import type { Reader } from '../shared/types.ts'

// The many ways people really keep a book log.
const readers: Reader[] = [{ id: 1, name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { id: 2, name: 'Rowan', ribbon: 'honey', charm: 'moon' }]
const read = (rows: Cell[][], name = 'Sheet1') => {
  const sheets = [readLog({ name, rows })].filter((s): s is LogSheet => !!s)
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
