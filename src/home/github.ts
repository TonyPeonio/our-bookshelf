/** Where the books are kept: a private repository, separate from the public one with the code. */
export const BOOKS_REPO: string = import.meta.env?.VITE_BOOKS_REPO ?? 'TonyPeonio/our-bookshelf-data'
const API: string = import.meta.env?.VITE_GITHUB_API ?? 'https://api.github.com'

export const KEY_SHAPE = /github_pat_\w{20,255}/

/** Opens GitHub's own form with everything filled in, except which repository. That has to be chosen by hand. */
export const newKeyUrl = () =>
  'https://github.com/settings/personal-access-tokens/new?' +
  new URLSearchParams({
    name: 'Our bookshelf', description: 'Lets the bookshelf save its books.', target_name: BOOKS_REPO.split('/')[0], expires_in: 'none', contents: 'write',
  })
export const allKeysUrl = 'https://github.com/settings/personal-access-tokens'

export type TroubleKind = 'offline' | 'key' | 'refused' | 'busy' | 'missing'
export class Trouble extends Error {
  kind: TroubleKind
  constructor(kind: TroubleKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export interface Got {
  text: string
  /** GitHub's fingerprint of the file. A save has to name the one it replaces. */
  sha: string
  etag: string | null
}

const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text)
  let s = ''
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(s)
}
const fromBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)))
const odd = (res: Response) => new Trouble('busy', `GitHub answered with a ${res.status}. We’ll try again soon.`)

/** Reads and saves text files in one repository. */
export class Repo {
  key: string
  name: string
  constructor(key: string, name = BOOKS_REPO) {
    this.key = key
    this.name = name
  }

  private async call(method: string, path: string, more: { body?: unknown; accept?: string; etag?: string | null; wait?: number } = {}): Promise<Response> {
    let res: Response
    try {
      res = await fetch(API + path, {
        method,
        // GitHub lets browsers reuse an answer for a minute, which is too long when two people share a shelf.
        cache: 'no-store',
        signal: AbortSignal.timeout(more.wait ?? 20000),
        headers: {
          authorization: `Bearer ${this.key}`,
          accept: more.accept ?? 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          ...(more.etag ? { 'if-none-match': more.etag } : {}),
        },
        body: more.body === undefined ? undefined : JSON.stringify(more.body),
      })
    } catch {
      throw new Trouble('offline', 'That needs a connection, and you’re offline.')
    }
    if (res.status === 401) throw new Trouble('key', 'GitHub doesn’t know that key. It may have been deleted.')
    const slowDown = res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after')))
    if (slowDown || res.status >= 500) throw new Trouble('busy', 'GitHub is busy just now. We’ll try again soon.')
    if (res.status === 403) throw new Trouble('refused', 'This key can’t save changes. Make a new one, with Contents set to “Read and write”.')
    return res
  }

  /** The file, `null` if there isn't one, or `'same'` if it hasn't changed since the given etag. */
  async read(path: string, etag?: string | null): Promise<Got | 'same' | null> {
    const res = await this.call('GET', `/repos/${this.name}/contents/${path}`, { etag })
    if (res.status === 304) return 'same'
    if (res.status === 404) return null
    if (!res.ok) throw odd(res)
    const { content, encoding, sha } = (await res.json()) as { content: string; encoding: string; sha: string }
    const tag = res.headers.get('etag')
    if (encoding === 'base64' && content) return { text: fromBase64(content), sha, etag: tag }
    // Files over a megabyte come separately.
    const blob = await this.call('GET', `/repos/${this.name}/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json', wait: 60000 })
    if (!blob.ok) throw odd(blob)
    return { text: await blob.text(), sha, etag: tag }
  }

  /** Saves the file and returns its new fingerprint, or `'moved'` if someone else saved since `sha`. */
  async write(path: string, text: string, sha: string | null, message: string): Promise<{ sha: string } | 'moved'> {
    const body = { message, content: toBase64(text), ...(sha ? { sha } : {}) }
    const res = await this.call('PUT', `/repos/${this.name}/contents/${path}`, { body, wait: 60000 })
    if (res.status === 409 || res.status === 422) return 'moved'
    if (res.status === 404) throw new Trouble('missing', 'This key doesn’t open the bookshelf’s repository any more.')
    if (!res.ok) throw odd(res)
    return { sha: ((await res.json()) as { content: { sha: string } }).content.sha }
  }

  /** Throws with a helpful reason unless this key opens the right repository, and only that one. */
  async check(): Promise<void> {
    const short = this.name.split('/')[1]
    const res = await this.call('GET', `/repos/${this.name}`)
    if (!res.ok) throw new Trouble('missing', `That key doesn’t open ${short}. On GitHub, choose “Only select repositories” and pick ${short}.`)
    if (!((await res.json()) as { private: boolean }).private) {
      throw new Trouble('refused', `${short} is public, so anyone could read your books. Make it private on GitHub first.`)
    }
    // The key goes to the other reader inside the invite, so it mustn't open anything else.
    const mine = await this.call('GET', '/user/repos?visibility=private&per_page=5&sort=pushed').then(
      (r) => (r.ok ? (r.json() as Promise<{ full_name: string }[]>) : []),
      () => [],
    )
    for (const { full_name: other } of mine) {
      if (other.toLowerCase() === this.name.toLowerCase()) continue
      const opens = await this.call('GET', `/repos/${other}/branches?per_page=1`).then((r) => r.ok, () => false)
      if (opens) {
        throw new Trouble('refused', `That key opens your other private repositories too, and the other reader will get a copy of it. Make one with “Only select repositories” and pick just ${short}.`)
      }
    }
  }
}
