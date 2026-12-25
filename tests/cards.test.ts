import { describe, expect, it } from 'vitest'
import type { ImportItem } from '../shared/types.ts'
import { CARD_COLOURS, freeColour } from '../src/home/cards.ts'
import { act, pack, unpack, type Change, type ShelfFile } from '../src/home/file.ts'

const start = act(null, { do: 'setUp', name: 'Shelf', readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'lagoon', charm: 'moon' }] }).file!
const after = (file: ShelfFile, ...changes: Change[]) => changes.reduce((f, c) => act(f, c).file!, file)
const add = (id: string, title: string, more: Partial<Extract<Change, { do: 'add' }>> = {}): Change =>
  ({ do: 'add', id, at: 1, by: 1, book: { title, authors: 'Odile Marsh' }, home: false, readBy: [], ...more })
const town: Change = { do: 'card', card: { id: 'town', name: 'Town library', colour: 'lagoon' } }
const hill: Change = { do: 'card', card: { id: 'hill', name: 'Hill library', colour: 'barn' } }
const cardsOf = (f: ShelfFile, id: string) => f.books.find((b) => b.id === id)!.cards

describe('library cards', () => {
  it('a book remembers the card it was added with, and any others it was borrowed with later', () => {
    let f = after(start, town, hill, add('a', 'The Lamplighter', { card: 'town' }), add('b', 'Fernhollow'))
    expect([cardsOf(f, 'a'), cardsOf(f, 'b')]).toEqual([['town'], null])
    // Adding it again, with another card this time.
    f = after(f, add('c', 'The Lamplighter', { card: 'hill' }), add('d', 'The Lamplighter'))
    expect(f.books).toHaveLength(2)
    expect(cardsOf(f, 'a')).toEqual(['town', 'hill'])
    f = after(f, { do: 'borrowed', id: 'a', card: 'town', yes: false }, { do: 'borrowed', id: 'b', card: 'hill', yes: true })
    expect([cardsOf(f, 'a'), cardsOf(f, 'b')]).toEqual([['hill'], ['hill']])
    expect(cardsOf(after(f, { do: 'borrowed', id: 'b', card: 'hill', yes: false }), 'b')).toBeNull()
    expect(unpack(pack(f))).toEqual(f)
  })

  it('making the same change twice does no harm', () => {
    const changes: Change[] = [town, add('a', 'The Lamplighter', { card: 'town' }), { do: 'borrowed', id: 'a', card: 'town', yes: true }]
    expect(after(start, ...changes, ...changes)).toEqual(after(start, ...changes))
  })

  it('a card can be renamed, and taken away and put back with its books', () => {
    const f = after(start, town, add('a', 'The Lamplighter', { card: 'town' }), { do: 'card', card: { id: 'town', name: 'Wren’s card', colour: 'moss' } })
    expect(f.cards).toEqual([{ id: 'town', name: 'Wren’s card', colour: 'moss' }])
    const away = after(f, { do: 'card', card: { ...f.cards[0], gone: true } })
    expect(cardsOf(away, 'a')).toEqual(['town'])
    expect(after(away, { do: 'card', card: f.cards[0] })).toEqual(f)
  })

  it('a whole series can come from one library', () => {
    const f = after(start, town, add('a', 'Saltwater Clocks'), add('z', 'Saltwater Bells'), {
      do: 'series', id: 's', at: 5, by: 1, name: 'Saltwater', add: [{ title: 'Saltwater Tides', authors: 'Odile Marsh', seriesNo: '2' }],
      have: [{ id: 'a', seriesNo: '1', mark: true }, { id: 'z', seriesNo: '3', mark: false }], home: false, readBy: [1], card: 'town',
    })
    expect(f.books.map((b) => [b.title, b.cards])).toEqual([['Saltwater Clocks', ['town']], ['Saltwater Bells', null], ['Saltwater Tides', ['town']]])
  })

  it('a shelf from before there were cards opens as it did', () => {
    const { cards: _, ...older } = after(start, add('a', 'The Lamplighter'))
    expect(unpack(pack(older as ShelfFile))).toEqual({ ...older, cards: [] })
  })

  it('gives new cards colours of their own for as long as there are any', () => {
    const cards = CARD_COLOURS.map((colour, i) => ({ id: String(i), name: String(i), colour }))
    expect(cards.map((c, i) => freeColour(cards.slice(0, i)) === c.colour)).not.toContain(false)
    expect(freeColour(cards)).toBe(CARD_COLOURS[0])
    expect(freeColour(cards.map((c) => (c.id === '3' ? { ...c, gone: true } : c)))).toBe(CARD_COLOURS[3])
  })
})

describe('library cards from Libby', () => {
  const loan = (title: string, libraries: string[] | undefined, more: Partial<ImportItem> = {}): ImportItem =>
    ({ kind: 'libby', externalId: title, title, authors: 'Odile Marsh', readers: [2], status: 'read', ...(libraries && { libraries }), ...more })
  const bring = (id: string, ...items: ImportItem[]): Change => ({ do: 'import', id, at: 9, by: 2, items })

  it('makes a card for each library, unless there is one by that name', () => {
    const f = after(start, town, bring('one', loan('The Lamplighter', ['Town Library']), loan('Fernhollow', ['Bay Library', 'Town library']), loan('A Map of Rooms', undefined)))
    expect(f.cards.map((c) => c.name)).toEqual(['Town library', 'Bay Library'])
    const bay = f.cards[1].id
    expect(f.books.map((b) => b.cards)).toEqual([['town'], [bay, 'town'], null])
    expect(f.cards[1].colour).not.toBe('lagoon')
  })

  it('finds a card again after it was renamed, and doesn’t bring back one that was taken away', () => {
    let f = after(start, bring('one', loan('The Lamplighter', ['Bay Library'])))
    const [bay] = f.cards
    f = after(f, { do: 'card', card: { ...bay, name: 'Rowan’s card' } }, bring('two', loan('Fernhollow', ['Bay Library'])))
    expect(f.cards.map((c) => c.name)).toEqual(['Rowan’s card'])
    expect(f.books.map((b) => b.cards)).toEqual([[bay.id], [bay.id]])
    f = after(f, { do: 'card', card: { ...bay, gone: true } }, bring('three', loan('A Map of Rooms', ['Bay Library'])))
    expect(f.cards).toHaveLength(1)
    expect(f.cards[0].gone).toBe(true)
  })

  it('adds the card to loans that were brought in before, without touching what was said about them since', () => {
    const f = after(start, bring('one', loan('The Lamplighter', undefined)), { do: 'reading', id: 'one-0', reader: 2, fields: null })
    expect(f.readings).toHaveLength(0)
    const next = after(f, bring('two', loan('The Lamplighter', ['Bay Library'])))
    expect(next.books[0].cards).toEqual([next.cards[0].id])
    expect(next.readings).toHaveLength(0)
    // And the time after that there is nothing new.
    expect(act(next, bring('three', loan('The Lamplighter', ['Bay Library']))).out).toMatchObject({ same: 1, update: 0 })
  })

  it('undoing an import takes the cards it made away again', () => {
    const f = after(start, town, bring('one', loan('The Lamplighter', ['Town library']), loan('Fernhollow', ['Bay Library'])))
    const undone = after(f, { do: 'undoImport', id: 'one' })
    expect([undone.cards.map((c) => c.id), undone.books]).toEqual([['town'], []])
  })
})
