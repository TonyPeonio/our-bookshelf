// The real program from worker/home.ts, keeping its files in memory. Nothing here touches the internet.
import { answer, type Store } from '../worker/home.ts'

export class TestHome {
  files = new Map<string, string>()
  site = 'http://localhost'
  timeline = async (_url: string): Promise<string> => '{"timeline":[]}'
  rescue: string | undefined
  /** Set to pretend the connection is gone. */
  down = false
  saves = 0
  /** Runs just before a save arrives, to let someone else get in first. */
  beforeSave: (() => void) | null = null

  private store: Store = {
    get: (name) => this.files.get(name) ?? null,
    put: (name, text) => void this.files.set(name, text),
    drop: (name) => void this.files.delete(name),
    names: (prefix) => [...this.files.keys()].filter((k) => k.startsWith(prefix)),
  }

  get key() {
    return this.files.get('key') ?? ''
  }
  get shelf(): string {
    return this.files.get('shelf') ?? ''
  }
  /** Puts a shelf there by hand, as if someone else had saved it. */
  set shelf(text: string) {
    this.files.set('shelf', text)
    let n = 0
    for (const c of text) n = (n * 31 + c.codePointAt(0)!) >>> 0
    this.files.set('sha', `by-hand-${n}-${text.length}`)
  }

  answer(req: Request): Promise<Response> {
    return answer(req, this.store, { sites: [this.site], timeline: (url) => this.timeline(url), rescue: this.rescue })
  }

  /** Stands in for the page's `fetch` in the logic tests. */
  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    if (this.down) throw new TypeError('Failed to fetch')
    if (init.method === 'PUT') {
      const first = this.beforeSave
      this.beforeSave = null
      first?.()
    }
    const res = await this.answer(new Request(new URL(String(input), 'https://books.example'), init))
    if (init.method === 'PUT' && res.ok) this.saves++
    return res
  }
}
