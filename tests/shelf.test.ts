import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportItem, ReadingFields } from '../shared/types.ts'
import { act, pack, unpack, type Change, type ShelfFile } from '../src/home/file.ts'
import { Repo, Trouble } from '../src/home/github.ts'
import { Keeper, SHELF, type Copy } from '../src/home/keeper.ts'
import { ANSWER, ASK, fetchTimeline } from '../src/home/libby.ts'
import { findDetails, lookupIsbn, searchBooks } from '../src/home/lookup.ts'
import { FakeGitHub, KEY, REPO } from './github.ts'

const devices: Device[] = []

/** A phone or a laptop, with its own copy of the shelf. */
class Device {
  seen: ShelfFile | null = null
  trouble: Trouble | null = null
  waiting: Change[] = []
  copy: Copy | null = null
  keeper: Keeper
  constructor(key = KEY, copy?: Copy) {
    devices.push(this)
    this.keeper = new Keeper(new Repo(key), {
      shelf: (f) => (this.seen = f), trouble: (t) => (this.trouble = t), waiting: (w) => (this.waiting = [...w]), copy: (c) => (this.copy = c),
    }, copy)
  }
  add = (title: string, more: Partial<Extract<Change, { do: 'add' }>> = {}) =>
    this.keeper.make({ do: 'add', id: crypto.randomUUID(), at: 1, by: 1, book: { title, authors: 'Jane Austen' }, home: false, readBy: [], ...more })
  bringIn = (items: ImportItem[], more: Partial<Extract<Change, { do: 'import' }>> = {}) =>
    this.keeper.make({ do: 'import', id: crypto.randomUUID(), at: 1000, by: 1, items, ...more })
  get books() {
    return (this.seen?.books ?? []).filter((b) => !b.removedAt)
  }
}
const READ: ReadingFields = { status: 'read', startedOn: null, finishedOn: null, rating: null, note: null }
const row = (title: string, extra: Partial<ImportItem> = {}): ImportItem => ({ kind: 'log', externalId: title, title, authors: 'Jane Austen', readers: [1], status: 'read', ...extra })

let github: FakeGitHub
let first: Device
beforeEach(async () => {
  github = new FakeGitHub()
  vi.stubGlobal('fetch', github.fetch)
  first = new Device()
  await first.keeper.look()
  expect(first.seen).toBeNull()
  first.keeper.make({ do: 'setUp', name: 'Our shelf', readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'lagoon', charm: 'moon' }] })
  expect(await first.keeper.send()).toBe(true)
})
afterEach(() => {
  // Anything still waiting to be saved would turn up in the next test.
  for (const d of devices.splice(0)) d.keeper.stop()
  vi.unstubAllGlobals()
})
const saved = () => unpack(github.files.get(SHELF)!)
const second = async () => {
  const d = new Device()
  await d.keeper.look()
  return d
}

describe('the saved file', () => {
  it('comes back exactly as it was, whatever is in it', () => {
    first.add('Señor “Quotes” \\ 日本語 🦊\nline two', { home: true, readBy: [1, 2] })
    first.bringIn([row('Emma', { note: 'null', rating: 7, atHome: true })])
    expect(unpack(pack(first.seen!))).toEqual(first.seen)
    expect(pack(first.seen!)).not.toContain(':null')
  })
  it('refuses a form it does not know, rather than spoiling it', async () => {
    github.save(SHELF, '{"version":2,"rev":9}')
    const d = await second()
    expect(d.trouble?.message).toMatch(/Reload/)
    expect(d.seen).toBeNull()
  })
})

describe('two devices', () => {
  it('see each other’s books', async () => {
    first.add('Emma')
    await first.keeper.send()
    expect((await second()).books.map((b) => b.title)).toEqual(['Emma'])
  })

  it('keep both changes when they save at the same time', async () => {
    first.add('Emma')
    await first.keeper.send()
    const other = await second()
    const { id } = other.books[0]
    first.keeper.make({ do: 'reading', id, reader: 1, fields: { ...READ, rating: 10 } })
    other.keeper.make({ do: 'reading', id, reader: 2, fields: { ...READ, note: 'Meddling!' } })
    first.add('Persuasion')
    other.add('Dune', { book: { title: 'Dune', authors: 'Frank Herbert' } })
    await Promise.all([first.keeper.send(), other.keeper.send()])
    await Promise.all([first.keeper.look(), other.keeper.look()])
    expect(saved().books.map((b) => b.title).sort()).toEqual(['Dune', 'Emma', 'Persuasion'])
    expect(saved().readings.map((r) => [r.readerId, r.rating, r.note]).sort()).toEqual([[1, 10, null], [2, null, 'Meddling!']])
    expect(first.seen).toEqual(other.seen)
  })

  it('make one book of the same book added on both', async () => {
    const other = await second()
    first.add('Emma', { readBy: [1] })
    other.add('EMMA', { readBy: [2] })
    await first.keeper.send()
    await other.keeper.send()
    expect(saved().books).toHaveLength(1)
    expect(saved().readings.map((r) => r.readerId)).toEqual([1, 2])
  })

  it('keep going when someone else gets in first, several times over', async () => {
    first.add('Emma')
    let n = 0
    const sneak = () => {
      const f = saved()
      github.save(SHELF, pack({ ...f, rev: f.rev + 1, name: 'Shelf ' + ++n }))
      if (n < 3) github.beforeSave = sneak
    }
    github.beforeSave = sneak
    expect(await first.keeper.send()).toBe(true)
    expect(saved()).toMatchObject({ name: 'Shelf 3', books: [{ title: 'Emma' }] })
  })

  it('ignore an older version that arrives late', async () => {
    const old = github.files.get(SHELF)!
    first.add('Emma')
    await first.keeper.send()
    const now = github.files.get(SHELF)!
    github.files.set(SHELF, old)
    await first.keeper.look()
    expect(first.books).toHaveLength(1)
    github.files.set(SHELF, now)
    await first.keeper.look()
    expect(first.books).toHaveLength(1)
  })
})

describe('without a connection', () => {
  it('keeps changes and saves them later', async () => {
    github.down = 'offline'
    first.add('Emma')
    expect(first.books).toHaveLength(1)
    expect(await first.keeper.send()).toBe(false)
    expect(first.trouble?.kind).toBe('offline')
    expect(first.waiting).toHaveLength(1)
    github.down = false
    expect(await first.keeper.send()).toBe(true)
    expect([first.trouble, first.waiting, saved().books.length]).toEqual([null, [], 1])
  })

  it('lets the next visit save what the last one could not', async () => {
    const { copy } = first
    github.down = 'offline'
    first.add('Emma')
    const left = JSON.parse(JSON.stringify(first.waiting)) as Change[]
    first.keeper.stop()
    const next = new Device(KEY, copy!)
    next.keeper.adopt(left)
    expect(next.books).toHaveLength(1)
    github.down = false
    await next.keeper.send()
    expect(saved().books).toHaveLength(1)
    // Making them once more, in case the first time did get through, does no harm.
    next.keeper.adopt(left)
    await next.keeper.send()
    expect(saved().books).toHaveLength(1)
  })

  it('says so when GitHub is busy, or the key can only look', async () => {
    github.down = 'busy'
    first.add('Emma')
    expect(await first.keeper.send()).toBe(false)
    expect(first.trouble?.kind).toBe('busy')
    github.down = false
    github.readOnly = true
    await first.keeper.send()
    expect(first.trouble?.message).toMatch(/Read and write/)
    first.keeper.stop()
  })
})

describe('saving', () => {
  it('puts quick changes in one save, and nothing in none', async () => {
    const before = github.history.length
    for (const t of ['A', 'B', 'C']) first.add(t)
    await first.keeper.send()
    expect(github.history.length).toBe(before + 1)
    first.keeper.make({ do: 'edit', id: 'no such book', edit: { title: 'x' } })
    await first.keeper.send()
    expect(github.history.length).toBe(before + 1)
  })

  it('copes with a library too big for GitHub’s usual answer', async () => {
    const items = Array.from({ length: 4000 }, (_, i) => row('Book number ' + i, { rating: (i % 10) + 1, note: 'It was “fine”, mostly. '.repeat(4) }))
    expect(first.bringIn(items)).toMatchObject({ add: 4000 })
    await first.keeper.send()
    expect(github.files.get(SHELF)!.length).toBeGreaterThan(1024 * 1024)
    expect((await second()).books).toHaveLength(4000)
  })
})

describe('the key', () => {
  const check = (key = KEY) => new Repo(key).check()
  it('opens the right repository, and only that', async () => {
    await expect(check()).resolves.toBeUndefined()
    await expect(check('github_pat_wrong')).rejects.toMatchObject({ kind: 'key' })
    await expect(new Repo(KEY, 'TonyPeonio/elsewhere').check()).rejects.toThrow(/Only select repositories/)
    github.opensOthers = true
    await expect(check()).rejects.toThrow(/other private repositories/)
    github.opensOthers = false
    github.isPrivate = false
    await expect(check()).rejects.toThrow(/public/)
  })
  it('says so when it stops working', async () => {
    github.keys.clear()
    await first.keeper.look()
    expect(first.trouble?.kind).toBe('key')
  })
})

describe('books', () => {
  const emma = { title: 'Emma', authors: 'Jane Austen', isbn: '9780141439587' }
  it('are added once, and it says so the second time', () => {
    const a = first.add('', { book: emma, home: true, readBy: [1] })
    const b = first.add('', { book: { ...emma, title: 'EMMA' }, home: true, readBy: [2] })
    expect([a.already, b]).toEqual([false, { id: a.id, already: true }])
    expect(first.seen!.sources).toMatchObject([{ kind: 'home', current: true }])
    expect(first.seen!.readings.map((r) => [r.readerId, r.status])).toEqual([[1, 'read'], [2, 'read']])
  })

  it('can be edited, taken off and put back', () => {
    const { id } = first.add('', { book: emma })
    first.keeper.make({ do: 'edit', id, edit: { spine: 'moss', genre: 'Classics', coverUrl: 'https://169.254.169.254/x' } })
    expect(first.books[0]).toMatchObject({ title: 'Emma', authors: 'Jane Austen', spine: 'moss', genre: 'Classics', coverUrl: null })
    first.keeper.make({ do: 'reading', id, reader: 1, fields: { ...READ, finishedOn: '2024-03', note: 'Again!' } })
    first.keeper.make({ do: 'remove', id, at: 5 })
    expect(first.books).toEqual([])
    first.keeper.make({ do: 'putBack', id })
    expect(first.seen!.readings[0].note).toBe('Again!')
    first.keeper.make({ do: 'remove', id, at: 6 })
    expect(first.add('', { book: emma })).toEqual({ id, already: false })
    expect(first.books).toHaveLength(1)
  })
})

describe('importing', () => {
  it('can be run again without doubling anything up', () => {
    const rows = [row('Emma', { rating: 8 }), row('Persuasion', { status: 'want' })]
    expect(first.bringIn(rows)).toMatchObject({ add: 2, update: 0 })
    expect(first.bringIn(rows)).toMatchObject({ add: 0, update: 0, same: 2 })
    expect(first.bringIn([row('Emma', { rating: 10 }), rows[1]])).toMatchObject({ update: 1, same: 1 })
    expect(first.books.map((b) => b.title)).toEqual(['Emma', 'Persuasion'])
    expect(first.seen!.readings.find((r) => r.status === 'read')?.rating).toBe(10)
  })

  it('leaves alone what you changed by hand, when the row did not change', () => {
    first.bringIn([row('Emma', { rating: 8 })])
    first.keeper.make({ do: 'reading', id: first.books[0].id, reader: 1, fields: { ...READ, rating: 3 } })
    first.bringIn([row('Emma', { rating: 8 })])
    expect(first.seen!.readings[0].rating).toBe(3)
  })

  it('joins the log, Libby and Kindle into one book, and notices loans going back', () => {
    first.bringIn([row('Emma')])
    first.bringIn([row('Emma', { kind: 'libby', externalId: 'L1', status: 'reading', readers: [2], dueOn: '2027-01-10' })], { libbyUrl: 'https://share.libbyapp.com/data/x.json' })
    first.bringIn([row('Emma', { kind: 'ku', externalId: 'B1', status: null }), row('Lady Susan', { kind: 'ku', externalId: 'B2', status: null })], { kuNow: ['B1', 'B2'] })
    expect(first.books).toHaveLength(2)
    expect(first.seen!.libbyUrl).toContain('share.libbyapp.com')
    expect(first.seen!.sources.map((s) => s.kind).sort()).toEqual(['ku', 'ku', 'libby', 'log'])
    expect(first.seen!.readings).toHaveLength(2)
    first.bringIn([row('Emma', { kind: 'ku', externalId: 'B1', status: null })], { kuNow: ['B1'] })
    expect(first.seen!.sources.filter((s) => s.kind === 'ku').map((s) => [s.externalId, s.current])).toEqual([['B1', true], ['B2', false]])
  })

  it('can be undone', () => {
    first.add('Dune', { book: { title: 'Dune', authors: 'Frank Herbert' } })
    first.bringIn([row('Emma', { atHome: true }), row('Persuasion')], { id: 'one' })
    first.keeper.make({ do: 'undoImport', id: 'one' })
    expect([first.books.map((b) => b.title), first.seen!.sources, first.seen!.readings]).toEqual([['Dune'], [], []])
    expect(first.bringIn([row('Emma')]).add).toBe(1)
  })

  it('does not bring back a book you took off the shelf', () => {
    first.bringIn([row('Emma')])
    first.keeper.make({ do: 'remove', id: first.books[0].id, at: 5 })
    expect(first.bringIn([row('Emma', { rating: 2 })])).toMatchObject({ leave: 1, add: 0 })
    expect(first.books).toEqual([])
  })

  it('counts a book with a row for each reader once', () => {
    expect(first.bringIn([row('Emma'), row('Emma', { externalId: 'Emma 2', readers: [2] })])).toEqual({ add: 1, update: 0, same: 0, leave: 0 })
    expect(first.seen!.readings).toHaveLength(2)
  })
})

describe('Libby', () => {
  const link = 'https://share.libbyapp.com/data/abc/libbytimeline-all-loans.json'
  it('only takes links from Libby', async () => {
    const asked = github.asked
    for (const bad of ['hello', 'https://evil.example/share.libbyapp.com', 'http://share.libbyapp.com/x']) await expect(fetchTimeline(new Repo(KEY), bad, 1)).rejects.toThrow(/share\.libbyapp/)
    expect(github.asked).toBe(asked)
  })
  it('asks the helper job and waits for the answer to this question', async () => {
    github.save(ANSWER, JSON.stringify({ id: 'an older question', text: 'old' }))
    const job = setInterval(() => {
      const ask = github.files.get(ASK)
      if (ask) github.save(ANSWER, JSON.stringify({ id: JSON.parse(ask).id, text: '{"timeline":[]}' }))
    }, 20)
    await expect(fetchTimeline(new Repo(KEY), link, 5)).resolves.toBe('{"timeline":[]}')
    clearInterval(job)
    expect(JSON.parse(github.files.get(ASK)!).url).toBe(link)
    expect(github.files.has(SHELF)).toBe(true)
  })
})

describe('looking things up', () => {
  const doc = { title: 'The Hobbit', author_name: ['J.R.R. Tolkien'], cover_i: 5, number_of_pages_median: 310, first_publish_year: 1937, subject: ['Fantasy'] }
  const cover = 'https://covers.openlibrary.org/b/id/5-L.jpg'
  const answer = (routes: [RegExp, unknown][]) => {
    const spy = vi.fn(async (input: string | URL | Request) => {
      const hit = routes.find(([re]) => re.test(String(input)))
      return hit ? new Response(JSON.stringify(hit[1])) : new Response('no', { status: 404 })
    })
    vi.stubGlobal('fetch', spy)
    return spy
  }

  it('finds a scanned book and remembers it', async () => {
    const spy = answer([[/api\/books/, { 'ISBN:9780547928227': { title: 'The Hobbit', number_of_pages: 300 } }], [/search\.json/, { docs: [doc] }]])
    expect(await lookupIsbn('9780547928227')).toMatchObject({ title: 'The Hobbit', authors: 'J.R.R. Tolkien', isbn: '9780547928227', pages: 300, year: 1937, genre: 'Fantasy', coverUrl: cover })
    const calls = spy.mock.calls.length
    await lookupIsbn('9780547928227')
    expect(spy.mock.calls.length).toBe(calls)
  })

  it('tells "never heard of it" from "nobody answered"', async () => {
    answer([])
    expect(await lookupIsbn('9780141439587')).toBeNull()
    expect(await searchBooks('emma')).toEqual([])
    expect(await findDetails({ title: 'Emma', authors: '', isbn: null })).toBeNull()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
    await expect(lookupIsbn('9780141439587')).rejects.toThrow(/connection/)
    expect(await findDetails({ title: 'Emma', authors: '', isbn: null })).toBeUndefined()
  })

  it('fills in details only from the same book', async () => {
    const { id } = first.add('The Hobbit', { book: { title: 'The Hobbit', authors: 'Tolkien' } })
    answer([[/search\.json/, { docs: [{ ...doc, title: 'The Hobbit Cookbook', cover_i: 9 }, doc] }]])
    const more = (await findDetails(first.books[0]))!
    const { file } = act(first.seen, { do: 'found', id, at: 7, more })
    expect(file!.books[0]).toMatchObject({ pages: 310, coverUrl: cover, title: 'The Hobbit', authors: 'Tolkien', lookedUpAt: 7 })
  })
})

it('uses the pretend repository everywhere in these tests', () => expect(new Repo(KEY).name).toBe(REPO))
