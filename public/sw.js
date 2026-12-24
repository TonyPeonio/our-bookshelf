// Lets the shelf open without a connection, for standing in a bookshop wondering "do we have this one?"
const SHELL = 'shelf-shell-1'
const FILES = 'shelf-files-1'
const COVERS = 'shelf-covers-1'
const KEEP = [SHELL, FILES, COVERS, 'shelf-data']
const MOST_COVERS = 600
const MOST_FILES = 160
/** A weak signal doesn't say no. It says nothing at all, for a long time. */
const PATIENCE = 2500

/** The site can live in a folder, such as /our-bookshelf/. */
const HOME = new URL('./', location.href).pathname
const inside = (url) => (url.origin === location.origin && url.pathname.startsWith(HOME) ? url.pathname.slice(HOME.length) : null)
const isBuilt = (url) => !!inside(url)?.startsWith('assets/')
const isPicture = (url) => /^(art\/)?[\w-]+\.(png|webmanifest)$/.test(inside(url) ?? '')

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.add(HOME)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  // Other sites can share this address, so only tidy up after ourselves.
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shelf-') && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The page sends a list of what it loaded before this helper was awake.
self.addEventListener('message', (e) => {
  const urls = (e.data?.keep ?? []).filter((u) => {
    const url = new URL(u)
    return isBuilt(url) || isPicture(url)
  })
  e.waitUntil(
    caches.open(FILES).then((c) =>
      Promise.all([...new Set(urls)].map(async (u) => (await c.match(u)) || c.add(u).catch(() => {}))),
    ),
  )
})

/** The page itself: the newest one, unless that takes too long. */
async function newestFirst(e) {
  const cache = await caches.open(SHELL)
  const fresh = fetch(e.request).then(async (res) => {
    if (res.ok) await cache.put(HOME, res.clone())
    return res
  })
  const saved = await cache.match(HOME)
  if (!saved) return fresh
  const wait = fresh.then((res) => (res.ok ? res : null), () => null)
  e.waitUntil(wait)
  return (await Promise.race([wait, new Promise((r) => setTimeout(r, PATIENCE))])) ?? saved
}

async function trim(cache, most) {
  const keys = await cache.keys()
  await Promise.all(keys.slice(0, Math.max(0, keys.length - most)).map((k) => cache.delete(k)))
}

async function savedFirst(request, name, most) {
  const cache = await caches.open(name)
  const saved = await cache.match(request)
  if (saved) return saved
  const res = await fetch(request)
  if (res.ok) {
    await cache.put(request, res.clone())
    await trim(cache, most)
  }
  return res
}

/** For pictures that keep their name when they change: the saved one now, a fresh one for next time. */
async function savedThenFresh(e) {
  const cache = await caches.open(FILES)
  const saved = await cache.match(e.request)
  const fresh = fetch(e.request).then(async (res) => {
    if (res.ok) await cache.put(e.request, res.clone())
    return res
  })
  if (!saved) return fresh
  e.waitUntil(fresh.catch(() => {}))
  return saved
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET') return
  // Covers that the page may read are kept too, so the shelf has them in the bookshop.
  if (url.hostname === 'covers.openlibrary.org' && e.request.mode === 'cors') return e.respondWith(savedFirst(e.request, COVERS, MOST_COVERS))
  if (inside(url) === null) return
  if (e.request.mode === 'navigate') return e.respondWith(newestFirst(e))
  // Built files have a fingerprint in their name, so a saved copy is never out of date.
  if (isBuilt(url)) return e.respondWith(savedFirst(e.request, FILES, MOST_FILES))
  if (isPicture(url)) e.respondWith(savedThenFresh(e))
})
