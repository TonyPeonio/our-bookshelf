import { describe, expect, it } from 'vitest'
import type { ImportItem, ReadingFields } from '../shared/types.ts'
import { act, leaveUnmarked, pack, planFor, rowKey, takenOff, unpack, withoutMark, type Change, type Counts, type ShelfFile } from '../src/home/file.ts'

const start = act(null, { do: 'setUp', name: 'Shelf', readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'lagoon', charm: 'moon' }] }).file!
const after = (file: ShelfFile, ...changes: Change[]) => changes.reduce((f, c) => act(f, c).file!, file)
const loan = (n: number, more: Partial<ImportItem> = {}): ImportItem =>
  ({ kind: 'ku', externalId: 'B' + n, title: 'Pretend Loan ' + n, authors: 'Odile Marsh', readers: [1], status: 'read', current: false, ...more })
const READ: ReadingFields = { status: 'read', startedOn: null, finishedOn: null, rating: null, note: null, times: null }

let imports = 0
/** Brings in a list the way the page does: first it works out what would happen, then it sends what is left. */
function bringIn(f: ShelfFile, items: ImportItem[], more: { id?: string; skipped?: string[] } = {}): { file: ShelfFile; counts: Counts; plan: string[] } {
  const steps = planFor(f, leaveUnmarked(f, items))
  const news = steps.filter((s) => s.do === 'add' || s.do === 'update').map((s) => s.item).filter((i) => !more.skipped?.includes(rowKey(i)))
  const { file, out } = act(f, { do: 'import', id: 'import' + imports++, at: 10, by: 1, items: news, ...more })
  return { file: unpack(pack(file!)), counts: out, plan: steps.map((s) => s.do) }
}
const on = (f: ShelfFile) => f.books.filter((b) => !b.removedAt).map((b) => b.title.slice(-1)).join('')
const idOf = (f: ShelfFile, n: number) => f.books.find((b) => b.title === 'Pretend Loan ' + n)!.id
const off = (f: ShelfFile, n: number, at = 20): Change => ({ do: 'remove', id: idOf(f, n), at })
const marks = (f: ShelfFile) => f.readings.map((r) => `${f.books.find((b) => b.id === r.bookId)!.title.slice(-1)} ${r.status}`)

describe('books taken off the shelf', () => {
  it('stay off when the list comes in again, whatever has changed in it', () => {
    let f = bringIn(start, [1, 2, 3, 4, 5].map((n) => loan(n))).file
    f = after(f, off(f, 1), off(f, 2), off(f, 3), off(f, 4))
    const again = bringIn(f, [
      loan(1),
      loan(2, { current: true, status: 'reading' }), // borrowed again
      { ...loan(3), kind: 'kindle', current: true, status: null }, // bought since
      loan(4, { externalId: 'OTHER', title: 'Pretend Loan 4 (Special Edition)' }), // another edition
      loan(5), loan(6),
    ])
    expect(again.plan).toEqual(['leave', 'leave', 'leave', 'leave', 'same', 'add'])
    expect(again.counts).toEqual({ add: 1, update: 0, same: 0, leave: 0 })
    expect(on(again.file)).toBe('56')
  })

  it('stay off when a page that still shows the old plan sends everything', () => {
    let f = bringIn(start, [loan(1), loan(2)]).file
    f = after(f, off(f, 1))
    const { file, out } = act(f, { do: 'import', id: 'old', at: 30, by: 1, items: [loan(1, { current: true }), loan(2)] })
    expect([on(file!), out]).toEqual(['2', { add: 0, update: 0, same: 1, leave: 1 }])
  })

  it('are listed, newest first, and can be put back as they were', () => {
    let f = bringIn(start, [1, 2, 3].map((n) => loan(n))).file
    const before = f
    f = after(f, off(f, 1, 20), off(f, 3, 21))
    expect(takenOff(f).map((b) => [b.title, b.removedAt])).toEqual([['Pretend Loan 3', 21], ['Pretend Loan 1', 20]])
    f = after(f, { do: 'putBack', id: idOf(f, 1) }, { do: 'putBack', id: idOf(f, 3) })
    expect(f).toEqual(before)
    expect(bringIn(f, [1, 2, 3].map((n) => loan(n))).plan).toEqual(['same', 'same', 'same'])
  })

  it('come back when you add them yourself', () => {
    let f = bringIn(start, [loan(1)]).file
    f = after(f, off(f, 1), { do: 'add', id: 'mine', at: 30, by: 1, book: { title: 'Pretend Loan 1', authors: 'Odile Marsh' }, home: false, readBy: [] })
    expect([on(f), takenOff(f)]).toEqual(['1', []])
  })

  it('are still remembered after the import they came with is undone', () => {
    let f = bringIn(start, [loan(1), loan(2)], { id: 'first' }).file
    f = after(f, off(f, 1), { do: 'undoImport', id: 'first' })
    expect(on(f)).toBe('')
    expect(on(bringIn(f, [loan(1), loan(2)]).file)).toBe('2')
  })

  it('don’t include a row of the log that made way for the right book', () => {
    const wrong: ImportItem = { kind: 'log', externalId: 'x', title: 'Fernhollow', authors: 'Fantasy', readers: [1], status: 'read', finishedOn: '2025-03-04' }
    let f = bringIn(start, [wrong]).file
    f = after(f, { do: 'add', id: 'right', at: 11, by: 1, book: { title: 'Fernhollow', authors: 'Odile Marsh' }, home: false, readBy: [] })
    f = bringIn(f, [{ ...wrong, externalId: 'y', authors: 'Odile Marsh' }]).file
    expect(f.books.map((b) => [b.authors, !!b.removedAt])).toEqual([['Fantasy', true], ['Odile Marsh', false]])
    expect(takenOff(f)).toEqual([])
    expect(takenOff(after(f, { do: 'remove', id: 'right', at: 40 })).map((b) => b.id)).toEqual(['right'])
  })
})

describe('other things that were taken away', () => {
  it('a mark doesn’t come back because a loan changed', () => {
    let f = bringIn(start, [loan(1), loan(2)]).file
    f = after(f, { do: 'reading', id: idOf(f, 1), reader: 1, fields: null })
    const items = [loan(1, { times: 2 }), loan(2, { times: 2 })]
    const again = bringIn(f, items)
    expect(marks(again.file)).toEqual(['2 read'])
    expect(again.file.readings[0].times).toBe(2)
    // After that there is nothing new to say about it.
    expect(bringIn(again.file, items).plan).toEqual(['same', 'same'])
  })

  it('a mark comes back when a reader makes it, and follows the list again', () => {
    let f = bringIn(start, [loan(1)]).file
    const id = idOf(f, 1)
    f = after(f, { do: 'reading', id, reader: 1, fields: null }, { do: 'reading', id, reader: 1, fields: READ })
    expect(f.unmarked).toEqual([])
    expect(bringIn(f, [loan(1, { times: 3 })]).file.readings[0].times).toBe(3)
  })

  it('a mark can still be made while bringing the list in', () => {
    let f = bringIn(start, [loan(1)]).file
    f = after(f, { do: 'reading', id: idOf(f, 1), reader: 1, fields: null })
    f = act(f, { do: 'import', id: 'picked', at: 30, by: 1, items: [loan(1, { times: 2 })] }).file!
    expect([marks(f), f.unmarked]).toEqual([['1 read'], []])
  })

  it('one reader’s mark has nothing to do with the other’s', () => {
    let f = bringIn(start, [loan(1)]).file
    f = after(f, { do: 'reading', id: idOf(f, 1), reader: 1, fields: null })
    f = bringIn(f, [loan(1, { kind: 'libby', externalId: 'L1', readers: [2] })]).file
    expect(f.readings.map((r) => [r.readerId, r.status])).toEqual([[2, 'read']])
  })

  it('“Not marked” is remembered from the preview', () => {
    const items = [loan(1), loan(2)]
    let f = act(start, { do: 'import', id: 'a', at: 10, by: 1, items: [{ ...withoutMark(items[0]), unmark: true }, items[1]] }).file!
    expect(marks(f)).toEqual(['2 read'])
    expect(bringIn(f, items).plan).toEqual(['same', 'same'])
    // The same for a log, until its row changes. That is written by hand.
    const row: ImportItem = { kind: 'log', externalId: 'r', title: 'Pretend Loan 3', authors: 'Odile Marsh', readers: [1], status: 'read', finishedOn: '2025-03-04' }
    f = act(f, { do: 'import', id: 'b', at: 11, by: 1, items: [{ ...withoutMark(row), unmark: true }] }).file!
    expect(bringIn(f, [row]).plan).toEqual(['same'])
    expect(marks(bringIn(f, [{ ...row, rating: 8 }]).file)).toEqual(['2 read', '3 read'])
  })

  it('a library card that was taken from a book isn’t picked again', () => {
    const libby = (more: Partial<ImportItem> = {}) => loan(1, { kind: 'libby', externalId: 'L1', status: 'reading', current: true, libraries: ['Hill Library'], ...more })
    let f = bringIn(start, [libby()]).file
    const id = idOf(f, 1)
    const [card] = f.books[0].cards!
    f = bringIn(after(f, { do: 'borrowed', id, card, yes: false }), [libby({ current: false, status: 'read' })]).file
    expect([f.books[0].cards, marks(f)]).toEqual([null, ['1 read']])
    // Picked by hand it stays, and it may be picked for the next loan again.
    f = after(f, { do: 'borrowed', id, card, yes: true })
    expect([f.books[0].cards, f.unmarked]).toEqual([[card], []])
  })

  it('rows that were left out start left out, until they are brought in', () => {
    const items = [loan(1), loan(2)]
    let f = bringIn(start, items, { skipped: ['ku/B2'] }).file
    expect([on(f), f.skipped]).toEqual(['1', ['ku/B2']])
    // Another list doesn't change that.
    f = bringIn(f, [loan(3)]).file
    expect(f.skipped).toEqual(['ku/B2'])
    f = bringIn(f, items).file
    expect([on(f), f.skipped]).toEqual(['132', []])
  })

  it('making the same changes twice does no harm, and older shelves still open', () => {
    const f = bringIn(start, [loan(1), loan(2)]).file
    const changes: Change[] = [off(f, 1), { do: 'reading', id: idOf(f, 2), reader: 1, fields: null }, { do: 'import', id: 'z', at: 9, by: 1, items: [], skipped: ['ku/B9'] }]
    expect(after(f, ...changes, ...changes)).toEqual(after(f, ...changes))
    const { unmarked: _, skipped: __, ...older } = f
    expect(unpack(JSON.stringify(older))).toEqual({ ...older, unmarked: [], skipped: [] })
  })
})
