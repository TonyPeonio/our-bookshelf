import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, pack, type ShelfFile } from '../src/home/file.ts'
import { libbyTimeline } from '../worker/home.ts'
import { TestHome } from './home.ts'

const shelf = (rev: number) =>
  pack({ ...act(null, { do: 'setUp', name: 'Shelf ' + rev, readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'lagoon', charm: 'moon' }] }).file, rev } as ShelfFile)

let home: TestHome
beforeEach(() => void (home = new TestHome()))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const claim = async () => ((await (await home.fetch('/api/door', { method: 'POST' })).json()) as { key: string }).key
/** Asks with the invite, unless told otherwise. */
const ask = (method: string, where: string, headers: Record<string, string> = {}, body?: string) =>
  home.fetch('/api/' + where, { method, body, headers: { authorization: 'Bearer ' + home.key, ...headers } })
const save = (text: string, replaces = 'none', headers = {}) => ask('PUT', 'shelf', { 'x-replaces': replaces, ...headers }, text)

describe('who gets in', () => {
  it('gives the first visitor the invite, and nobody after that', async () => {
    expect((await ask('GET', 'door')).status).toBe(404)
    // Looking doesn't claim it.
    expect(home.files.size).toBe(0)
    const key = await claim()
    expect(key).toMatch(/^shelf_[\w-]{32}$/)
    expect((await home.fetch('/api/door', { method: 'POST' })).status).toBe(401)
    expect(home.key).toBe(key)
  })

  it('turns away every kind of question without the invite', async () => {
    const key = await claim()
    await save(shelf(1))
    const before = JSON.stringify([...home.files])
    const almost = key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A')
    for (const authorization of ['', 'Bearer ', 'Bearer ' + almost, 'Bearer ' + key + 'x', 'Bearer ' + key.slice(0, -1), 'Bearer undefined']) {
      for (const [method, where] of [['GET', 'shelf'], ['PUT', 'shelf'], ['GET', 'door'], ['POST', 'door'], ['POST', 'libby'], ['GET', 'older'], ['GET', 'whatever']]) {
        const res = await ask(method, where, { authorization, 'x-replaces': home.files.get('sha')! }, method === 'GET' ? undefined : shelf(2))
        expect([authorization, method, where, res.status]).toEqual([authorization, method, where, 401])
        expect(await res.text()).not.toContain('Wren')
      }
    }
    expect(JSON.stringify([...home.files])).toBe(before)
  })

  it('makes a new invite, and the old one stops working', async () => {
    const old = await claim()
    const { key } = await (await ask('POST', 'door')).json()
    expect(key).not.toBe(old)
    expect((await ask('GET', 'door', { authorization: 'Bearer ' + old })).status).toBe(401)
    expect((await ask('GET', 'door', { authorization: 'Bearer ' + key })).status).toBe(200)
  })

  it('can be opened again by the owner of the account when every invite is lost', async () => {
    const old = await claim()
    const pass = 'f'.repeat(64)
    const rescue = () => ask('POST', 'door', { authorization: 'Bearer ' + pass })
    expect((await rescue()).status).toBe(401)
    home.rescue = ''
    expect((await ask('POST', 'door', { authorization: '' })).status).toBe(401)
    home.rescue = pass
    expect((await rescue()).status).toBe(200)
    expect(home.key).not.toBe(old)
  })

  it('only answers pages from the shelf’s own site', async () => {
    await claim()
    const allowed = async (origin: string, method = 'GET') => (await ask(method, 'door', { origin })).headers.get('access-control-allow-origin')
    expect(await allowed(home.site)).toBe(home.site)
    expect(await allowed(home.site, 'OPTIONS')).toBe(home.site)
    for (const other of ['https://evil.example', home.site + '.evil.example', 'null']) expect([await allowed(other), await allowed(other, 'OPTIONS')]).toEqual([null, null])
  })
})

describe('the file', () => {
  beforeEach(() => claim())
  it('is only replaced by someone who saw the newest one', async () => {
    expect((await ask('GET', 'shelf')).status).toBe(404)
    const { sha } = await (await save(shelf(1))).json()
    expect((await save(shelf(2))).status).toBe(409)
    expect((await save(shelf(2), 'x'.repeat(40))).status).toBe(409)
    expect((await save(shelf(2), sha)).status).toBe(200)
    const got = await ask('GET', 'shelf')
    expect(await got.text()).toBe(shelf(2))
    expect((await ask('GET', 'shelf', { 'if-none-match': got.headers.get('etag')! })).status).toBe(304)
  })

  it('lets just one of many saves at the same moment through', async () => {
    const { sha } = await (await save(shelf(1))).json()
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => save(shelf(10 + i), sha)))
    expect(all.filter((r) => r.status === 200)).toHaveLength(1)
    expect(all.filter((r) => r.status === 409)).toHaveLength(11)
  })

  it('is never swapped for something that isn’t a shelf', async () => {
    const { sha } = await (await save(shelf(1))).json()
    for (const bad of ['', 'hello', '[]', 'null', '{"version":2}', '{"version":1,"rev":3}']) expect((await save(bad, sha)).status).toBe(400)
    expect(home.shelf).toBe(shelf(1))
  })

  it('keeps how the shelf was at the start of each day, for ninety days', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    let sha = 'none'
    for (let day = 0; day < 100; day++) {
      vi.setSystemTime(Date.UTC(2026, 0, 1 + day, 9))
      for (const rev of [day * 2 + 1, day * 2 + 2]) ({ sha } = await (await save(shelf(rev), sha)).json())
    }
    const { days } = (await (await ask('GET', 'older')).json()) as { days: string[] }
    expect([days.length, days[0], days.at(-1)]).toEqual([90, '2026-04-10', '2026-01-11'])
    // What was there that morning: the last save of the day before.
    expect(await (await ask('GET', 'older/2026-04-10')).text()).toBe(shelf(198))
    expect((await ask('GET', 'older/2020-01-01')).status).toBe(404)
    expect((await ask('GET', 'older/key')).status).toBe(404)
  })
})

describe('Libby', () => {
  const link = 'https://share.libbyapp.com/data/abc/libbytimeline-all-loans.json'
  it('only ever asks Libby', async () => {
    const spy = vi.fn(async (u: string | URL | Request) => (String(u) === link ? new Response(null, { status: 302, headers: { location: 'http://192.168.0.1/admin' } }) : new Response('secret')))
    vi.stubGlobal('fetch', spy)
    for (const bad of ['hello', 'https://evil.example/share.libbyapp.com', 'http://share.libbyapp.com/x', 'https://share.libbyapp.com.evil.example/', 'file:///C:/x']) await expect(libbyTimeline(bad)).rejects.toThrow(/share\.libbyapp/)
    expect(spy).not.toHaveBeenCalled()
    await expect(libbyTimeline(link)).rejects.toThrow(/Export the timeline again/)
    expect(spy).toHaveBeenCalledTimes(1)
  })
  it('brings back the timeline', async () => {
    vi.stubGlobal('fetch', async (u: string | URL | Request) => (String(u) === link ? new Response(null, { status: 302, headers: { location: 'https://cdn.libbyapp.com/t.json' } }) : new Response('{"timeline":[]}')))
    await expect(libbyTimeline(link)).resolves.toBe('{"timeline":[]}')
  })
})
