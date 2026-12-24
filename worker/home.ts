// Keeps the books. GitHub Pages can show the site but can't save anything, so this small program does the saving.
// Everything it decides is in this file. `index.ts` connects it to Cloudflare.

const MOST = 20_000_000
const KEEP_DAYS = 90

/** Where the files are. Nothing here waits, so two saves can't get in between each other. */
export interface Store {
  get(name: string): string | null
  put(name: string, text: string): void
  drop(name: string): void
  names(prefix: string): string[]
}
export interface Options {
  /** The sites that may use this from a browser. */
  sites: string[]
  timeline?: (url: string) => Promise<string>
  /** Set for a moment by `npm run new-invite`, for when everyone has lost the invite. */
  rescue?: string
}

/** A problem to tell the person about, in words. */
class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * Whether this looks like a shelf, going by both ends. The free plan allows ten milliseconds of thinking for each
 * request, and reading a big library from end to end would use most of that. The page checks all of it anyway.
 */
const isShelf = (text: string) => /^\{"version":1,"rev":\d+,/.test(text.slice(0, 60)) && text.trimEnd().endsWith('}') && text.includes('"books":[') && text.includes('"readings":[')
/** Takes equally long wherever the difference is. */
function same(a: string, b: string) {
  let odd = a.length ^ b.length
  for (let i = 0; i < a.length; i++) odd |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length)
  return odd === 0
}
const makeKey = () => 'shelf_' + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll('+', '-').replaceAll('/', '_')

const toUrl = (raw: string, base?: URL) => {
  try {
    return new URL(raw, base)
  } catch {
    return null
  }
}
/** Libby's server doesn't let web pages read a timeline, so the page asks us. We only ever ask Libby. */
export async function libbyTimeline(raw: string): Promise<string> {
  const isLibby = (u: URL) => u.protocol === 'https:' && /(^|\.)libbyapp\.com$/.test(u.hostname)
  let url = toUrl(raw.trim())
  if (!url || !isLibby(url) || url.hostname !== 'share.libbyapp.com') throw new Problem(422, 'A Libby timeline link starts with https://share.libbyapp.com')
  for (let hops = 0; hops < 4; hops++) {
    const res: Response | null = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(25000), headers: { accept: 'application/json, text/csv' } }).catch(() => null)
    const next: URL | null = res && res.status >= 300 && res.status < 400 ? toUrl(res.headers.get('location') ?? '', url) : null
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

/** Keeps the shelf as it was at the start of each day, for ninety days. */
function keepOlder(store: Store, text: string) {
  const name = `older/${new Date().toISOString().slice(0, 10)}`
  if (store.get(name) !== null) return
  store.put(name, text)
  for (const old of store.names('older/').sort().slice(0, -KEEP_DAYS)) store.drop(old)
}

async function decide(req: Request, store: Store, { timeline = libbyTimeline, rescue }: Options): Promise<Response> {
  const { pathname } = new URL(req.url)
  const json = (data: unknown, status = 200) => Response.json(data, { status })
  const read = async () => {
    if (Number(req.headers.get('content-length') ?? 0) > MOST) throw new Problem(413, 'That’s too much to save in one go.')
    const text = await req.text()
    if (text.length > MOST) throw new Problem(413, 'That’s too much to save in one go.')
    return text
  }

  const shown = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  const rescued = !!rescue && rescue.length >= 32 && same(shown, rescue)
  const key = store.get('key')
  if (key === null) {
    // Nobody lives here yet. Whoever puts up the shelf gets the first key.
    if (pathname !== '/api/door' || req.method !== 'POST') return json({ problem: 'No shelf yet.' }, 404)
    const first = makeKey()
    store.put('key', first)
    return json({ key: first })
  }
  if (!rescued && !same(shown, key)) return json({ problem: 'That needs an invite.' }, 401)

  switch (`${req.method} ${pathname}`) {
    case 'GET /api/door':
      return json({ key })
    case 'POST /api/door': {
      const next = makeKey()
      store.put('key', next)
      return json({ key: next })
    }
    case 'GET /api/shelf': {
      const sha = store.get('sha')
      if (sha === null) return json({ problem: 'No shelf yet.' }, 404)
      const etag = `"${sha}"`
      if (req.headers.get('if-none-match')?.replace(/^W\//, '') === etag) return new Response(null, { status: 304, headers: { etag } })
      return new Response(store.get('shelf'), { headers: { 'content-type': 'application/json', 'x-sha': sha, etag } })
    }
    case 'PUT /api/shelf': {
      const text = await read()
      if (!isShelf(text)) throw new Problem(400, 'That isn’t a shelf.')
      const sha = crypto.randomUUID()
      // From here to the end nothing waits, so only one of two saves can win.
      if ((store.get('sha') ?? 'none') !== req.headers.get('x-replaces')) return json({ problem: 'Someone else saved first.' }, 409)
      const now = store.get('shelf')
      if (now !== null) keepOlder(store, now)
      store.put('shelf', text)
      store.put('sha', sha)
      return json({ sha })
    }
    case 'GET /api/older':
      return json({ days: store.names('older/').map((n) => n.slice(6)).sort().reverse() })
    case 'POST /api/libby': {
      const { url } = JSON.parse(await read()) as { url?: unknown }
      return json({ text: await timeline(String(url)) })
    }
  }
  const day = req.method === 'GET' ? pathname.match(/^\/api\/older\/(\d{4}-\d\d-\d\d)$/)?.[1] : undefined
  const old = day ? store.get(`older/${day}`) : null
  return old === null ? json({ problem: 'Nothing here.' }, 404) : new Response(old, { headers: { 'content-type': 'application/json' } })
}

export async function answer(req: Request, store: Store, options: Options): Promise<Response> {
  const from = req.headers.get('origin') ?? ''
  const headers: Record<string, string> = {
    vary: 'Origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    ...(options.sites.includes(from) ? { 'access-control-allow-origin': from, 'access-control-expose-headers': 'ETag, X-Sha' } : {}),
  }
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...headers, 'access-control-allow-methods': 'GET, PUT, POST', 'access-control-allow-headers': 'Authorization, Content-Type, If-None-Match, X-Replaces', 'access-control-max-age': '7200' },
    })
  }
  let res: Response
  try {
    res = await decide(req, store, options)
  } catch (e) {
    if (!(e instanceof Problem)) console.error(e)
    const { status, message } = e instanceof Problem ? e : { status: 500, message: 'Something went wrong while saving. We’ll try again soon.' }
    res = Response.json({ problem: message }, { status })
  }
  for (const [name, value] of Object.entries(headers)) res.headers.set(name, value)
  return res
}
