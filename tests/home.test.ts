import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { libbyTimeline } from '../server/home.ts'
import { act, pack, type ShelfFile } from '../src/home/file.ts'
import { FROM_OUTSIDE, FROM_OWN_NETWORK, TestHome } from './home.ts'

const shelf = (rev: number) =>
  pack({ ...act(null, { do: 'setUp', name: 'Shelf ' + rev, readers: [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'lagoon', charm: 'moon' }] }).file, rev } as ShelfFile)

let home: TestHome
beforeEach(async () => void (home = await new TestHome().start()))
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  await home.stop()
})
const ask = (method: string, where: string, headers: Record<string, string> = {}, body?: string) =>
  home.fetch('/api/' + where, { method, body, headers: { 'x-shelf': '1', ...headers } })
const save = (text: string, replaces = 'none', headers = {}) => ask('PUT', 'shelf', { 'x-replaces': replaces, ...headers }, text)
/** Asks without any help from fetch, which won't let us choose the Host. */
const raw = (target: string, headers: http.OutgoingHttpHeaders) =>
  new Promise<{ status: number; body: string }>((done, fail) => {
    const { port } = new URL(home.origin)
    http.get({ host: '127.0.0.1', port, path: target, headers }, (res) => {
      let body = ''
      res.on('data', (d) => (body += d)).on('end', () => done({ status: res.statusCode!, body }))
    }).on('error', fail)
  })

describe('who gets in', () => {
  it('lets in this computer and the owner’s own network, and nobody else without the invite', async () => {
    await save(shelf(1))
    const invited = { authorization: 'Bearer ' + home.key }
    const status = async (h: Record<string, string>) => (await ask('GET', 'shelf', h)).status
    expect(await status({})).toBe(200)
    expect(await status(FROM_OWN_NETWORK)).toBe(200)
    expect(await status(FROM_OUTSIDE)).toBe(401)
    expect(await status({ ...FROM_OUTSIDE, authorization: 'Bearer ' + home.key.slice(0, -1) + '~' })).toBe(401)
    expect(await status({ ...FROM_OUTSIDE, ...invited })).toBe(200)
    // Brought by Tailscale, but from a device without a person.
    expect(await status({ 'x-forwarded-for': '100.64.0.9' })).toBe(401)
    // Someone outside who claims to be in the network, or on this very computer.
    expect(await status({ ...FROM_OUTSIDE, 'tailscale-user-login': 'reader@example.com' })).toBe(401)
    expect((await raw('/api/shelf', { host: 'localhost', ...FROM_OUTSIDE })).status).toBe(401)
    // Another site that points its own name at this computer.
    expect((await raw('/api/shelf', { host: 'evil.example' })).status).toBe(401)
  })

  it('turns away every kind of question from outside, not just the shelf', async () => {
    for (const [method, where] of [['GET', 'shelf'], ['PUT', 'shelf'], ['GET', 'door'], ['POST', 'door'], ['POST', 'libby'], ['GET', 'whatever']]) expect((await ask(method, where, FROM_OUTSIDE, method === 'GET' ? undefined : '{}')).status).toBe(401)
    expect(home.shelf).toBe('')
  })

  it('makes a new invite for the owner only, and the old one stops working', async () => {
    const old = { ...FROM_OUTSIDE, authorization: 'Bearer ' + home.key }
    expect(await (await ask('GET', 'door', old)).json()).toMatchObject({ key: home.key, own: false, everywhere: true })
    expect((await ask('POST', 'door', old)).status).toBe(403)
    const { key } = await (await ask('POST', 'door', FROM_OWN_NETWORK)).json()
    expect(key).toBe(home.key)
    expect((await ask('GET', 'door', old)).status).toBe(401)
    expect((await ask('GET', 'door', { ...old, authorization: 'Bearer ' + key })).status).toBe(200)
  })

  it('ignores changes that another site sends through someone’s browser', async () => {
    const res = await home.fetch('/api/shelf', { method: 'PUT', body: shelf(1), headers: { 'x-replaces': 'none', 'content-type': 'text/plain' } })
    expect([res.status, home.shelf]).toEqual([403, ''])
    expect((await ask('OPTIONS', 'shelf')).headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('the file', () => {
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
    const older = path.join(home.books, 'older')
    for (let i = 0; i < 100; i++) fs.writeFileSync(path.join(older, `shelf-${new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)}.json`), 'old')
    fs.writeFileSync(path.join(older, 'my own notes.txt'), 'keep me')
    let { sha } = await (await save(shelf(1))).json()
    for (const rev of [2, 3]) ({ sha } = await (await save(shelf(rev), sha)).json())
    const today = `shelf-${new Date().toISOString().slice(0, 10)}.json`
    expect(fs.readFileSync(path.join(older, today), 'utf8')).toBe(shelf(1))
    const left = fs.readdirSync(older)
    expect(left.filter((f) => f.endsWith('.json'))).toHaveLength(90)
    expect(left).toContain('my own notes.txt')
    expect(left).not.toContain('shelf-2020-01-01.json')
  })
})

describe('the site', () => {
  it('hands out the site and nothing else on the computer', async () => {
    fs.writeFileSync(path.join(home.dir, 'index.html'), '<p>hello')
    expect(await (await home.fetch('/')).text()).toBe('<p>hello')
    for (const sneaky of ['/../../package.json', '/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/x', '/C:/Windows/win.ini', '/C:%5CWindows%5Cwin.ini', '/..%5c..%5cpackage.json', '/index.html%00.png', '/books']) {
      expect([sneaky, (await raw(sneaky, { host: 'localhost' })).status]).toEqual([sneaky, 404])
    }
    expect((await raw('/%zz', { host: 'localhost' })).status).toBe(404)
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
