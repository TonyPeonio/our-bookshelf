/* Talks to the shelf's home: the small program in server/home.ts, on a computer the readers own. */

/** What an invite link carries. Devices in the owner's own network get in without one. */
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
  /** The fingerprint of the file. A save has to name the one it replaces. */
  sha: string
  etag: string | null
}
export interface Door {
  key: string
  /** Where other devices find the shelf, if they can. */
  address: string | null
  /** Whether that works from anywhere, or only inside the owner's own network. */
  everywhere: boolean
  /** Whether this device is in that network. */
  own: boolean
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
      res = await fetch(`./api/${path}`, {
        method,
        cache: 'no-store',
        signal: AbortSignal.timeout(more.wait ?? 10000),
        headers: { 'x-shelf': '1', ...(key ? { authorization: `Bearer ${key}` } : {}), ...more.headers },
        body: more.body,
      })
    } catch {
      throw new Trouble('offline', 'That needs a connection to the shelf’s computer, and it can’t be reached just now.')
    }
    if (res.status === 401) throw new Trouble('key', 'That invite doesn’t fit any more. Ask for a new one.')
    // Tailscale answers with these when the computer is on but the shelf isn't running.
    if (res.status >= 502 && res.status <= 504) throw new Trouble('offline', 'The shelf’s computer isn’t ready yet. Try again in a moment.')
    if (!res.ok && res.status !== 304 && res.status !== 404 && res.status !== 409) {
      const said = await res.json().then((r: { problem?: string }) => r.problem, () => null)
      throw new Trouble('busy', said ?? `The shelf’s computer answered with a ${res.status}. We’ll try again soon.`)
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
    return res.status === 409 ? 'moved' : ((await res.json()) as { sha: string })
  }

  /** Knocks. Being let in also tells us the invite to give the other reader. */
  door = async (key = this.key) => (await this.call('GET', 'door', { key })).json() as Promise<Door>
  /** Makes a new invite. Phones that came in with the old one are shut out. */
  changeKey = async () => (await this.call('POST', 'door')).json() as Promise<Door>

  async timeline(url: string): Promise<string> {
    const res = await this.call('POST', 'libby', { body: JSON.stringify({ url }), headers: { 'content-type': 'application/json' }, wait: 60000 })
    return ((await res.json()) as { text: string }).text
  }
}
