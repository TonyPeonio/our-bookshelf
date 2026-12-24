/* Talks to the shelf's home: the small program in worker/home.ts that saves the books. */

/** Its address, filled in by vite.config.ts. */
declare const BOOKS_AT: string

/** What an invite link carries. */
export const KEY_SHAPE = /shelf_[\w-]{32}/

export type TroubleKind = 'offline' | 'key' | 'busy' | 'missing'
export class Trouble extends Error {
  kind: TroubleKind
  constructor(kind: TroubleKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export interface Got {
  text: string
  /** Changes with every save. A save has to name the one it replaces. */
  sha: string
  etag: string | null
}
export class Home {
  key: string | null
  constructor(key: string | null = null) {
    this.key = key
  }

  private async call(method: string, path: string, more: { key?: string | null; body?: string; headers?: Record<string, string>; wait?: number } = {}): Promise<Response> {
    const key = more.key === undefined ? this.key : more.key
    let res: Response
    try {
      res = await fetch(`${BOOKS_AT}/api/${path}`, {
        method,
        cache: 'no-store',
        signal: AbortSignal.timeout(more.wait ?? 10000),
        headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...more.headers },
        body: more.body,
      })
    } catch {
      throw new Trouble('offline', 'That needs a connection, and the shelf can’t be reached just now.')
    }
    if (res.status === 401) throw new Trouble('key', 'That invite doesn’t fit any more. Ask for a new one.')
    if (!res.ok && res.status !== 304 && res.status !== 404 && res.status !== 409) {
      const said = await res.json().then((r: { problem?: string }) => r.problem, () => null)
      throw new Trouble('busy', said ?? `The shelf answered with a ${res.status}. We’ll try again soon.`)
    }
    return res
  }

  /** The shelf, `null` if there isn't one, or `'same'` if it hasn't changed since the given etag. */
  async read(etag?: string | null): Promise<Got | 'same' | null> {
    const res = await this.call('GET', 'shelf', { headers: etag ? { 'if-none-match': etag } : {}, wait: 20000 })
    if (res.status === 304) return 'same'
    if (res.status === 404) return null
    return { text: await res.text(), sha: res.headers.get('x-sha') ?? '', etag: res.headers.get('etag') }
  }

  /** Saves the shelf and returns its new fingerprint, or `'moved'` if someone else saved since `sha`. */
  async write(text: string, sha: string | null): Promise<{ sha: string } | 'moved'> {
    const res = await this.call('PUT', 'shelf', { body: text, headers: { 'content-type': 'application/json', 'x-replaces': sha ?? 'none' }, wait: 40000 })
    if (res.status === 409) return 'moved'
    if (!res.ok) throw new Trouble('missing', 'The saved shelf isn’t where it should be. What you see here is this device’s copy.')
    return (await res.json()) as { sha: string }
  }

  /** Knocks. `false` means nobody has put up a shelf here yet. */
  async door(key: string | null): Promise<boolean> {
    return (await this.call('GET', 'door', { key })).ok
  }
  /** Makes the first invite, or a new one. Phones that came in with the old one are shut out. */
  async newKey(): Promise<string> {
    const { key } = (await (await this.call('POST', 'door')).json()) as { key: string }
    return key
  }

  async timeline(url: string): Promise<string> {
    const res = await this.call('POST', 'libby', { body: JSON.stringify({ url }), headers: { 'content-type': 'application/json' }, wait: 60000 })
    return ((await res.json()) as { text: string }).text
  }
}
