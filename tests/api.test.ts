import { describe, expect, it, vi } from 'vitest'
import type { ImportItem } from '../shared/types.ts'
import { Device, freshShelf, logRow, readers } from './device.ts'

const shelf = freshShelf()

describe('the front door', () => {
  it('keeps strangers out and lets the second reader in with the key', async () => {
    const other = new Device(shelf)
    for (const path of ['/library', '/household/key', '/covers/x', '/lookup/search?q=emma']) {
      expect((await other.call('GET', path)).status).toBe(401)
    }
    expect((await other.call('POST', '/import', {})).status).toBe(401)
    expect((await other.call('POST', '/setup', { name: 'Mine now', readers, me: 1 })).status).toBe(409)
    expect((await other.call('GET', '/hello')).body).toEqual({ setUp: true, signedIn: false, me: null })
    expect((await other.call('POST', '/join', { key: 'wrong words' })).status).toBe(401)

    const { key } = (await shelf.first.call('GET', '/household/key')).body
    expect(key.split('-')).toHaveLength(6)
    expect((await other.call('POST', '/join', { key: '  ' + key.toUpperCase().replaceAll('-', ' ') })).status).toBe(200)
    expect((await other.call('PUT', '/me/2')).body.me).toBe(2)
    expect((await other.library()).me).toBe(2)
  })

  it('stops guessing', async () => {
    const other = new Device(shelf)
    const codes = []
    for (let i = 0; i < 14; i++) codes.push((await other.call('POST', '/join', { key: 'nope ' + i })).status)
    expect(codes[0]).toBe(401)
    expect(codes.at(-1)).toBe(429)
  })

  it('signs other devices out when the key changes', async () => {
    const other = new Device(shelf)
    await other.call('POST', '/join', { key: (await shelf.first.call('GET', '/household/key')).body.key })
    expect((await other.call('GET', '/library')).status).toBe(200)
    await shelf.first.call('POST', '/household/key')
    expect((await other.call('GET', '/library')).status).toBe(401)
    expect((await shelf.first.call('GET', '/library')).status).toBe(200)
  })

  it('refuses writes sent from another website', async () => {
    const res = await shelf.first.call('PATCH', '/household', { name: 'x' }, { origin: 'https://elsewhere.example' })
    expect(res.status).toBe(403)
  })
})

describe('books', () => {
  const emma = { title: 'Emma', authors: 'Jane Austen', isbn: '9780141439587' }

  it('adds once, and says so the second time', async () => {
    const a = await shelf.first.call('POST', '/books', { book: emma, home: true, readBy: [1] })
    const b = await shelf.first.call('POST', '/books', { book: { ...emma, title: 'EMMA' }, home: true, readBy: [2] })
    expect(a.body.already).toBe(false)
    expect(b.body).toEqual({ id: a.body.id, already: true })
    const lib = await shelf.first.library()
    expect(lib.books).toHaveLength(1)
    expect(lib.sources).toMatchObject([{ kind: 'home', current: true }])
    expect(lib.readings.map((r) => [r.readerId, r.status])).toEqual([[1, 'read'], [2, 'read']])
  })

  it('edits, takes away and puts back', async () => {
    const { id } = (await shelf.first.call('POST', '/books', { book: emma })).body
    await shelf.first.call('PATCH', '/books/' + id, { spine: 'moss', genre: 'Classics' })
    await shelf.first.call('PUT', `/books/${id}/readings/1`, { status: 'read', rating: 9, finishedOn: '2024-03', note: 'Again!' })
    let lib = await shelf.first.library()
    expect(lib.books[0]).toMatchObject({ title: 'Emma', authors: 'Jane Austen', spine: 'moss', genre: 'Classics' })
    expect(lib.readings[0]).toMatchObject({ rating: 9, finishedOn: '2024-03', note: 'Again!' })

    await shelf.first.call('DELETE', '/books/' + id)
    lib = await shelf.first.library()
    expect([lib.books, lib.readings, lib.sources]).toEqual([[], [], []])
    await shelf.first.call('POST', `/books/${id}/restore`)
    expect((await shelf.first.library()).readings[0].note).toBe('Again!')
  })

  it('refuses nonsense', async () => {
    const { id } = (await shelf.first.call('POST', '/books', { book: emma })).body
    expect((await shelf.first.call('POST', '/books', { book: { title: '' } })).status).toBe(400)
    expect((await shelf.first.call('PUT', `/books/${id}/readings/3`, { status: 'read' })).status).toBe(404)
    expect((await shelf.first.call('PUT', `/books/${id}/readings/1`, { status: 'eaten' })).status).toBe(400)
    expect((await shelf.first.call('PATCH', '/books/' + id, { coverUrl: 'https://169.254.169.254/x' })).status).toBe(400)
  })

  it('answers "nothing new" cheaply, until something changes', async () => {
    const etag = (await shelf.first.call('GET', '/library')).headers.get('etag')!
    expect((await shelf.first.call('GET', '/library', undefined, { 'if-none-match': etag })).status).toBe(304)
    await shelf.first.call('POST', '/books', { book: emma })
    expect((await shelf.first.call('GET', '/library', undefined, { 'if-none-match': etag })).status).toBe(200)
  })
})

describe('importing', () => {
  const send = (items: ImportItem[], more = {}) =>
    shelf.first.call('POST', '/import', { importId: crypto.randomUUID(), kind: 'log', items, ...more })

  it('can be run again without doubling anything up', async () => {
    const rows = [logRow('Emma', { rating: 8 }), logRow('Persuasion', { status: 'want' })]
    expect((await send(rows)).body).toMatchObject({ add: 2, update: 0 })
    expect((await send(rows)).body).toMatchObject({ add: 0, update: 0, same: 2 })
    expect((await send([logRow('Emma', { rating: 10 }), rows[1]])).body).toMatchObject({ update: 1, same: 1 })
    const lib = await shelf.first.library()
    expect(lib.books.map((b) => b.title)).toEqual(['Emma', 'Persuasion'])
    expect(lib.readings.find((r) => r.status === 'read')?.rating).toBe(10)
  })

  it('leaves alone what you changed by hand, when the row did not change', async () => {
    await send([logRow('Emma', { rating: 8 })])
    const id = (await shelf.first.library()).books[0].id
    await shelf.first.call('PUT', `/books/${id}/readings/1`, { status: 'read', rating: 3 })
    await send([logRow('Emma', { rating: 8 })])
    expect((await shelf.first.library()).readings[0].rating).toBe(3)
  })

  it('joins the log, Libby and Kindle into one book', async () => {
    await send([logRow('Emma')])
    await send([logRow('Emma', { kind: 'libby', externalId: 'L1', status: 'reading', readers: [2], dueOn: '2027-01-10' })], { kind: 'libby', libbyUrl: 'https://share.libbyapp.com/data/x.json' })
    await send([logRow('Emma', { kind: 'ku', externalId: 'B1', status: null }), logRow('Lady Susan', { kind: 'ku', externalId: 'B2', status: null })], { kind: 'ku', kuNow: ['B1', 'B2'] })
    let lib = await shelf.first.library()
    expect(lib.books).toHaveLength(2)
    expect(lib.libbyUrl).toContain('share.libbyapp.com')
    expect(lib.sources.map((s) => s.kind).sort()).toEqual(['ku', 'ku', 'libby', 'log'])
    expect(lib.readings).toHaveLength(2)
    // Next time, one of the Kindle Unlimited loans has gone back.
    await send([logRow('Emma', { kind: 'ku', externalId: 'B1', status: null })], { kind: 'ku', kuNow: ['B1'] })
    lib = await shelf.first.library()
    expect(lib.sources.filter((s) => s.kind === 'ku').map((s) => [s.externalId, s.current]).sort()).toEqual([['B1', true], ['B2', false]])
  })

  it('can be undone', async () => {
    await shelf.first.call('POST', '/books', { book: { title: 'Dune', authors: 'Frank Herbert' } })
    const importId = crypto.randomUUID()
    await send([logRow('Emma'), logRow('Persuasion')], { importId })
    expect((await shelf.first.call('POST', `/import/${importId}/undo`)).body).toEqual({ removed: 2 })
    const lib = await shelf.first.library()
    expect(lib.books.map((b) => b.title)).toEqual(['Dune'])
    expect(lib.sources).toEqual([])
    expect((await send([logRow('Emma')])).body.add).toBe(1)
  })
})

describe('looking things up', () => {
  const answer = (routes: [RegExp, unknown][]) => {
    const spy = vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input)
      const hit = routes.find(([re]) => re.test(url))
      return hit ? new Response(typeof hit[1] === 'string' ? hit[1] : JSON.stringify(hit[1])) : new Response('no', { status: 404 })
    })
    vi.stubGlobal('fetch', spy)
    return spy
  }
  const doc = { title: 'The Hobbit', author_name: ['J.R.R. Tolkien'], cover_i: 5, number_of_pages_median: 310, first_publish_year: 1937, subject: ['Fantasy'] }

  it('finds a scanned book and remembers it', async () => {
    const spy = answer([[/api\/books/, { 'ISBN:9780547928227': { title: 'The Hobbit', number_of_pages: 300 } }], [/search\.json/, { docs: [doc] }]])
    const one = await shelf.first.call('GET', '/lookup/isbn/054792822X')
    expect(one.body.book).toMatchObject({ title: 'The Hobbit', authors: 'J.R.R. Tolkien', isbn: '9780547928227', pages: 300, year: 1937, genre: 'Fantasy', coverUrl: 'https://covers.openlibrary.org/b/id/5-L.jpg' })
    const calls = spy.mock.calls.length
    await shelf.first.call('GET', '/lookup/isbn/9780547928227')
    expect(spy.mock.calls.length).toBe(calls)
  })

  it('is kind when a book is unknown or the service is down', async () => {
    answer([])
    expect((await shelf.first.call('GET', '/lookup/isbn/9780547928227')).status).toBe(404)
    expect((await shelf.first.call('GET', '/lookup/isbn/012345678905')).status).toBe(400)
    expect((await shelf.first.call('GET', '/lookup/search?q=hobbit')).body).toEqual({ books: [] })
  })

  it('fills in details only from the same book', async () => {
    await shelf.first.call('POST', '/books', { book: { title: 'The Hobbit', authors: 'Tolkien' } })
    const id = (await shelf.first.library()).books[0].id
    answer([[/search\.json/, { docs: [{ ...doc, title: 'The Hobbit Cookbook', cover_i: 9 }, doc] }]])
    expect((await shelf.first.call('POST', `/books/${id}/details`)).body).toEqual({ found: true })
    expect((await shelf.first.library()).books[0]).toMatchObject({ pages: 310, coverUrl: 'https://covers.openlibrary.org/b/id/5-L.jpg', title: 'The Hobbit' })
  })

  it('only fetches Libby links from Libby', async () => {
    const spy = answer([[/share\.libbyapp\.com/, '{"timeline":[]}']])
    expect((await shelf.first.call('POST', '/libby', { url: 'https://evil.example/share.libbyapp.com' })).status).toBe(400)
    expect((await shelf.first.call('POST', '/libby', { url: 'hello' })).status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
    expect((await shelf.first.call('POST', '/libby', { url: 'https://share.libbyapp.com/data/abc/libbytimeline-all-loans.json' })).body.text).toBe('{"timeline":[]}')
  })
})
