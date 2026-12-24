// The real program from server/home.ts, in a folder of its own that is thrown away afterwards.
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import type http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { openHome, type Network } from '../server/home.ts'

const realFetch = globalThis.fetch

/** What Tailscale adds to a request from the open internet, and to one from the owner's own network. */
export const FROM_OUTSIDE = { 'tailscale-funnel-request': '?1', 'x-forwarded-for': '203.0.113.5' }
export const FROM_OWN_NETWORK = { 'tailscale-user-login': 'reader@example.com', 'x-forwarded-for': '100.64.0.7' }

export class TestHome {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-test-'))
  books = path.join(this.dir, 'books')
  origin = ''
  everywhere = true
  timeline = async (_url: string): Promise<string> => '{"timeline":[]}'
  /** Set to pretend the connection is gone, or the computer is on but the shelf isn't. */
  down: false | 'offline' | 'asleep' = false
  /** Headers added to every request that goes through `fetch` below. */
  from: Record<string, string> = {}
  saves = 0
  /** Runs just before a save arrives, to let someone else get in first. */
  beforeSave: (() => void) | null = null
  private server: http.Server | null = null

  async start(site = this.dir) {
    this.server = openHome({
      site, books: this.books, timeline: (url) => this.timeline(url),
      network: async (): Promise<Network> => ({ address: this.origin, everywhere: this.everywhere }),
    })
    await new Promise<void>((done) => this.server!.listen(0, '127.0.0.1', done))
    this.origin = `http://localhost:${(this.server.address() as AddressInfo).port}/`
    return this
  }
  async stop() {
    this.server?.closeAllConnections()
    await new Promise((done) => this.server?.close(done))
    fs.rmSync(this.dir, { recursive: true, force: true })
  }

  get key() {
    return fs.readFileSync(path.join(this.books, 'invite-key.txt'), 'utf8').trim()
  }
  get file() {
    return path.join(this.books, 'shelf.json')
  }
  get shelf(): string {
    return fs.existsSync(this.file) ? fs.readFileSync(this.file, 'utf8') : ''
  }
  set shelf(text: string) {
    fs.writeFileSync(this.file, text)
  }

  /** Stands in for the page's `fetch` in the logic tests. */
  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    if (this.down === 'offline') throw new TypeError('Failed to fetch')
    if (this.down === 'asleep') return new Response('', { status: 502 })
    if (init.method === 'PUT') {
      const first = this.beforeSave
      this.beforeSave = null
      first?.()
    }
    const res = await realFetch(new URL(String(input), this.origin), { ...init, headers: { ...(init.headers as Record<string, string>), ...this.from } })
    if (init.method === 'PUT' && res.ok) this.saves++
    return res
  }
}
