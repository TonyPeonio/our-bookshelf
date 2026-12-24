// The shelf's home: a small program on a computer you own. It hands out the site and keeps the books in one file.
// It only listens to this computer. Tailscale brings other devices to it, over a secure address.
import { execFile } from 'node:child_process'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

const MOST = 25_000_000
const KEEP_DAYS = 90
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', svg: 'image/svg+xml',
  wasm: 'application/wasm', woff2: 'font/woff2', woff: 'font/woff', webmanifest: 'application/manifest+json',
}

/** Where other devices find this computer, and whether that works from outside your own network too. */
export interface Network {
  address: string
  everywhere: boolean
}
export interface Options {
  /** The folder with the built site. */
  site: string
  /** The folder the books are kept in. */
  books: string
  network?: () => Promise<Network | null>
  timeline?: (url: string) => Promise<string>
}

const fingerprint = (text: string | Buffer) => createHash('sha256').update(text).digest('hex').slice(0, 40)
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())

/** A problem to tell the person about, in words. */
class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Saves a file so that a power cut leaves either the old one or the new one, never half of one. */
function put(file: string, text: string) {
  const draft = file + '.new'
  const f = fs.openSync(draft, 'w')
  try {
    fs.writeSync(f, text)
    fs.fsyncSync(f)
  } finally {
    fs.closeSync(f)
  }
  fs.renameSync(draft, file)
}
function get(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (e) {
    // Only a file that really isn't there counts as "no shelf yet".
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Libby's server doesn't let web pages read a timeline, so the page asks us. We only ever ask Libby. */
export async function libbyTimeline(raw: string): Promise<string> {
  const isLibby = (u: URL) => u.protocol === 'https:' && /(^|\.)libbyapp\.com$/.test(u.hostname)
  let url = URL.parse(raw.trim())
  if (!url || !isLibby(url) || url.hostname !== 'share.libbyapp.com') throw new Problem(422, 'A Libby timeline link starts with https://share.libbyapp.com')
  for (let hops = 0; hops < 4; hops++) {
    const res: Response | null = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(25000), headers: { accept: 'application/json, text/csv' } }).catch(() => null)
    const next: URL | null = res && res.status >= 300 && res.status < 400 ? URL.parse(res.headers.get('location') ?? '', url) : null
    if (next) {
      if (!isLibby(next)) break
      url = next
      continue
    }
    if (!res?.ok) break
    const text = await res.text()
    if (text.length > 8_000_000) throw new Problem(422, 'That timeline is too big to read in one go.')
    return text
  }
  throw new Problem(422, 'Libby didn’t answer for that link. Export the timeline again and paste the new link.')
}

/** Asks Tailscale how it shares the given port. */
export function askTailscale(port: number): Promise<Network | null> {
  const app = process.platform === 'win32' ? 'C:\\Program Files\\Tailscale\\tailscale.exe' : 'tailscale'
  return new Promise((done) => {
    execFile(app, ['serve', 'status', '--json'], { windowsHide: true, timeout: 8000 }, (failed, out) => {
      if (failed) return done(null)
      try {
        const { Web = {}, AllowFunnel = {} } = JSON.parse(out) as {
          Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>
          AllowFunnel?: Record<string, boolean>
        }
        const ours = Object.entries(Web).find(([, w]) => w.Handlers?.['/']?.Proxy?.endsWith(`:${port}`))
        done(ours ? { address: `https://${ours[0].replace(/:443$/, '')}/`, everywhere: !!AllowFunnel[ours[0]] } : null)
      } catch {
        done(null)
      }
    })
  })
}

export function openHome({ site, books, network, timeline = libbyTimeline }: Options): http.Server {
  const shelfFile = path.join(books, 'shelf.json')
  const keyFile = path.join(books, 'invite-key.txt')
  const older = path.join(books, 'older')
  fs.mkdirSync(older, { recursive: true })

  let key = get(keyFile)?.trim() ?? ''
  const newKey = () => {
    key = 'shelf_' + randomBytes(24).toString('base64url')
    put(keyFile, key + '\n')
  }
  if (!/^shelf_[\w-]{32}$/.test(key)) newKey()

  /** Keeps the shelf as it was at the start of each day, for ninety days. */
  const keepOlder = (text: string) => {
    const file = path.join(older, `shelf-${new Date().toISOString().slice(0, 10)}.json`)
    if (fs.existsSync(file)) return
    put(file, text)
    const days = fs.readdirSync(older).filter((f) => /^shelf-\d{4}-\d\d-\d\d\.json$/.test(f)).sort()
    for (const f of days.slice(0, -KEEP_DAYS)) fs.rmSync(path.join(older, f))
  }

  /**
   * Who is asking? Tailscale puts its own notes on everything it brings, and removes any that a visitor made up.
   * - `home`: this computer, or a device signed in to your own Tailscale network.
   * - `guest`: anyone who has the invite.
   */
  const whoIs = (req: http.IncomingMessage): 'home' | 'guest' | null => {
    const h = req.headers
    const brought = Object.keys(h).some((name) => name.startsWith('tailscale-') || name.startsWith('x-forwarded-') || name === 'forwarded')
    // The name check keeps out other sites that point their own name at this computer.
    if (!brought && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h.host ?? '')) return 'home'
    if (h['tailscale-user-login'] && !h['tailscale-funnel-request']) return 'home'
    const shown = h.authorization?.replace(/^Bearer /, '')
    return shown && same(shown, key) ? 'guest' : null
  }

  const read = async (req: http.IncomingMessage) => {
    const parts: Buffer[] = []
    let size = 0
    for await (const part of req as AsyncIterable<Buffer>) {
      if ((size += part.length) > MOST) throw new Problem(413, 'That’s too much to save in one go.')
      parts.push(part)
    }
    return Buffer.concat(parts).toString('utf8')
  }

  const send = (req: http.IncomingMessage, res: http.ServerResponse, status: number, body: string | Buffer, headers: Record<string, string>) => {
    const zip = body.length > 1400 && !/image|font|wasm/.test(headers['content-type'] ?? '') && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))
    const out = zip ? gzipSync(body, { level: 5 }) : Buffer.from(body as string)
    res.writeHead(status, {
      'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'x-frame-options': 'DENY',
      vary: 'accept-encoding', 'content-length': String(out.length), ...(zip ? { 'content-encoding': 'gzip' } : {}), ...headers,
    })
    res.end(req.method === 'HEAD' ? undefined : out)
  }

  const answer = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const { pathname } = new URL(req.url ?? '/', 'http://home')
    const json = (status: number, data: unknown, more = {}) => send(req, res, status, JSON.stringify(data), { 'content-type': 'application/json', 'cache-control': 'no-store', ...more })

    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Problem(405, 'No.')
      let name = '\0'
      try {
        name = decodeURIComponent(pathname).slice(1) || 'index.html'
      } catch {
        // Not an address anyone would type. It gets the same answer as any other wrong one.
      }
      const file = path.resolve(site, name)
      const inside = file.startsWith(path.resolve(site) + path.sep)
      if (!inside || name.includes('\0') || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return send(req, res, 404, 'Nothing here.', { 'content-type': 'text/plain' })
      const body = fs.readFileSync(file)
      const etag = `"${fingerprint(body)}"`
      // Built files have a fingerprint in their name, so they never change.
      const keep = { etag, 'cache-control': name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }
      if (req.headers['if-none-match'] === etag) return void res.writeHead(304, keep).end()
      return send(req, res, 200, body, { 'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream', ...keep })
    }

    const who = whoIs(req)
    if (!who) return json(401, { problem: 'That needs an invite.' })
    // Another site can't add this header without asking us first, and we never say yes.
    if (req.method !== 'GET' && !req.headers['x-shelf']) return json(403, { problem: 'That didn’t come from the shelf.' })

    switch (`${req.method} ${pathname}`) {
      case 'GET /api/shelf': {
        const text = get(shelfFile)
        if (text === null) return json(404, { problem: 'No shelf yet.' })
        const etag = `"${fingerprint(text)}"`
        if (req.headers['if-none-match'] === etag) return void res.writeHead(304, { etag }).end()
        return send(req, res, 200, text, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-sha': fingerprint(text), etag })
      }
      case 'PUT /api/shelf': {
        const text = await read(req)
        let next: { version?: unknown; rev?: unknown; books?: unknown; readings?: unknown }
        try {
          next = JSON.parse(text)
        } catch {
          throw new Problem(400, 'That isn’t a shelf.')
        }
        if (next?.version !== 1 || typeof next.rev !== 'number' || !Array.isArray(next.books) || !Array.isArray(next.readings)) throw new Problem(400, 'That isn’t a shelf.')
        // From here to the end nothing waits, so two saves can't get in between each other.
        const now = get(shelfFile)
        if ((now === null ? 'none' : fingerprint(now)) !== req.headers['x-replaces']) return json(409, { problem: 'Someone else saved first.' })
        if (now !== null) keepOlder(now)
        put(shelfFile, text)
        return json(200, { sha: fingerprint(text) })
      }
      case 'GET /api/door':
      case 'POST /api/door': {
        if (req.method === 'POST') {
          if (who !== 'home') throw new Problem(403, 'Only a device in the shelf’s own network can do that.')
          newKey()
        }
        return json(200, { key, own: who === 'home', ...((await network?.()) ?? { address: null, everywhere: false }) })
      }
      case 'POST /api/libby': {
        const { url } = JSON.parse(await read(req)) as { url: string }
        return json(200, { text: await timeline(String(url)) })
      }
      default:
        return json(404, { problem: 'Nothing here.' })
    }
  }

  return http.createServer((req, res) => {
    answer(req, res).catch((e: unknown) => {
      if (!(e instanceof Problem)) console.error(new Date().toISOString(), req.method, req.url, e)
      if (res.headersSent) return void res.destroy()
      const { status, message } = e instanceof Problem ? e : { status: 500, message: 'The shelf’s computer had a problem saving or reading. It’s in its log.' }
      send(req, res, status, JSON.stringify({ problem: message }), { 'content-type': 'application/json' })
    })
  })
}

// Started on its own: `node home.ts`, next to the `site` folder that `npm run move-in` puts there.
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const here = import.meta.dirname
  const port = Number(process.env.SHELF_PORT ?? 5280)
  const log = path.join(here, 'log.txt')
  if ((fs.statSync(log, { throwIfNoEntry: false })?.size ?? 0) > 1_000_000) fs.rmSync(log)
  console.error = (...parts: unknown[]) => fs.appendFileSync(log, parts.map((p) => (p instanceof Error ? p.stack : String(p))).join(' ') + '\n')
  const server = openHome({ site: path.join(here, 'site'), books: path.join(here, 'books'), network: () => askTailscale(port) })
  server.on('error', (e) => {
    console.error(new Date().toISOString(), e)
    process.exit(1)
  })
  server.listen(port, '127.0.0.1', () => console.log(`The shelf is open on http://localhost:${(server.address() as AddressInfo).port}`))
}
