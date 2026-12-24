import fs from 'node:fs'
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import type { ImportItem, Library } from '../shared/types.ts'
import type { Env } from '../worker/auth.ts'
import app from '../worker/index.ts'

export const readers = [{ name: 'Wren', ribbon: 'berry', charm: 'leaf' }, { name: 'Rowan', ribbon: 'lagoon', charm: 'moon' }]

interface Shelf {
  env: Env
  first: Device
}

/** A phone or a laptop, with its own cookie. */
export class Device {
  cookie = ''
  shelf: Shelf
  constructor(shelf: Shelf) {
    this.shelf = shelf
  }
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(
      'https://shelf.test/api' + path,
      {
        method,
        headers: { cookie: this.cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      },
      this.shelf.env,
    )
    const set = res.headers.get('set-cookie')
    if (set) this.cookie = set.split(';')[0]
    const text = await res.text()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, headers: res.headers, body: (text.startsWith('{') ? JSON.parse(text) : text) as any }
  }
  async library() {
    return (await this.call('GET', '/library')).body as Library
  }
}

/** A real D1 database, in memory, with the real migrations, emptied and set up again before each test. */
export function freshShelf(): Shelf {
  const shelf = {} as Shelf
  let stop: () => Promise<void>
  beforeAll(async () => {
    const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: false })
    shelf.env = { DB: proxy.env.DB }
    stop = proxy.dispose
    for (const file of fs.readdirSync('migrations').sort()) {
      const sql = fs.readFileSync('migrations/' + file, 'utf8').replace(/--.*$/gm, '')
      await proxy.env.DB.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => proxy.env.DB.prepare(s)))
    }
  }, 40000)
  afterAll(() => stop?.())
  beforeEach(async () => {
    const { DB } = shelf.env
    const tables = ['readings', 'sources', 'books', 'imports', 'lookups', 'sessions', 'join_attempts', 'readers', 'household']
    await DB.batch(tables.map((t) => DB.prepare(`DELETE FROM ${t}`)))
    shelf.first = new Device(shelf)
    expect((await shelf.first.call('POST', '/setup', { name: 'Our shelf', readers, me: 1 })).status).toBe(200)
  })
  afterEach(() => vi.unstubAllGlobals())
  return shelf
}

export const logRow = (title: string, extra: Partial<ImportItem> = {}): ImportItem => ({
  kind: 'log', externalId: title, title, authors: 'Jane Austen', readers: [1], status: 'read', ...extra,
})
