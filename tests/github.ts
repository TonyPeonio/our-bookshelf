// A pretend GitHub with one private repository, answering the few questions the shelf asks. Nothing here touches the real one.
import { createHash } from 'node:crypto'

export const REPO = 'TonyPeonio/our-bookshelf-data'
export const KEY = 'github_pat_11PRETEND0' + 'x'.repeat(40)

interface Ask {
  method: string
  url: string
  headers: Record<string, string>
  body?: string | null
}
export interface Answer {
  status: number
  headers: Record<string, string>
  body: string
}

const fingerprint = (text: string) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex')

export class FakeGitHub {
  keys = new Set([KEY])
  files = new Map<string, string>()
  history: string[] = []
  isPrivate = true
  /** Another private repository of the same person, and whether the key wrongly opens it. */
  opensOthers = false
  readOnly = false
  /** Set to pretend the connection, or GitHub itself, is gone. */
  down: false | 'offline' | 'busy' = false
  asked = 0
  /** Runs just before a save is looked at, to let someone else get in first. */
  beforeSave: (() => void) | null = null

  save(path: string, text: string, message = 'By hand') {
    this.files.set(path, text)
    this.history.push(message)
  }

  answer({ method, url, headers, body }: Ask): Answer {
    this.asked++
    const say = (status: number, data?: unknown, more: Record<string, string> = {}): Answer => ({
      status,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag, Retry-After, X-RateLimit-Remaining', ...more },
      body: data === undefined ? '' : typeof data === 'string' ? data : JSON.stringify(data),
    })
    if (method === 'OPTIONS') return say(204, undefined, { 'access-control-allow-headers': 'Authorization, Content-Type, If-None-Match, X-GitHub-Api-Version, Accept', 'access-control-allow-methods': 'GET, PUT' })
    if (this.down === 'busy') return say(503, { message: 'Service unavailable' })
    if (!this.keys.has((headers.authorization ?? '').replace('Bearer ', ''))) return say(401, { message: 'Bad credentials' })
    const { pathname } = new URL(url)
    if (pathname === '/user/repos') return say(200, [{ full_name: REPO }, { full_name: 'TonyPeonio/other' }])
    if (pathname.startsWith('/repos/TonyPeonio/other/')) return this.opensOthers ? say(200, []) : say(404, { message: 'Not Found' })
    if (!pathname.startsWith(`/repos/${REPO}`)) return say(404, { message: 'Not Found' })
    const rest = pathname.slice(`/repos/${REPO}`.length)
    if (!rest) return say(200, { full_name: REPO, private: this.isPrivate })

    const blob = rest.match(/^\/git\/blobs\/(\w+)$/)
    if (blob) {
      const text = [...this.files.values()].find((t) => fingerprint(t) === blob[1])
      return text === undefined ? say(404, { message: 'Not Found' }) : say(200, text)
    }
    const path = decodeURIComponent(rest.replace('/contents/', ''))
    if (method === 'GET') {
      const text = this.files.get(path)
      if (text === undefined) return say(404, { message: 'Not Found' })
      const sha = fingerprint(text)
      const etag = `W/"${sha}"`
      if (headers['if-none-match'] === etag) return say(304, undefined, { etag })
      const big = Buffer.byteLength(text) > 1024 * 1024
      return say(200, { sha, size: Buffer.byteLength(text), encoding: big ? 'none' : 'base64', content: big ? '' : Buffer.from(text).toString('base64').replace(/.{60}/g, '$&\n') }, { etag })
    }
    if (method !== 'PUT') return say(404, { message: 'Not Found' })
    if (this.readOnly) return say(403, { message: 'Resource not accessible by personal access token' })
    const first = this.beforeSave
    this.beforeSave = null
    first?.()
    const sent = JSON.parse(body ?? '{}') as { message: string; content: string; sha?: string }
    const now = this.files.get(path)
    if (now !== undefined && !sent.sha) return say(422, { message: `Invalid request.\n\n"sha" wasn't supplied.` })
    if (now !== undefined && sent.sha !== fingerprint(now)) return say(409, { message: `${path} does not match ${sent.sha}` })
    const text = Buffer.from(sent.content, 'base64').toString('utf8')
    this.save(path, text, sent.message)
    return say(now === undefined ? 201 : 200, { content: { sha: fingerprint(text) } })
  }

  /** Stands in for `fetch` in the logic tests. */
  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    if (this.down === 'offline') throw new TypeError('Failed to fetch')
    const headers = Object.fromEntries(new Headers(init.headers).entries())
    const a = this.answer({ method: init.method ?? 'GET', url: String(input), headers, body: init.body as string })
    return new Response(a.status === 304 || a.status === 204 ? null : a.body, { status: a.status, headers: a.headers })
  }
}
