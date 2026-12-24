// Serves the built site from a folder, the way GitHub Pages does, next to a pretend GitHub, and opens it in Edge or Chrome.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { FakeGitHub, KEY } from '../github.ts'

const dist = path.join(import.meta.dirname, '../../dist')
const FOLDER = '/our-bookshelf/'
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', wasm: 'application/wasm', woff2: 'font/woff2', woff: 'font/woff', webmanifest: 'application/manifest+json' }
/** Set this to a folder to keep screenshots. */
const PICTURES = process.env.SHELF_PICTURES
export { KEY }

export async function startShelf() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-test-'))
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x')
    const file = path.join(dist, pathname.slice(FOLDER.length) || 'index.html')
    if (!pathname.startsWith(FOLDER) || !file.startsWith(dist) || !fs.existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(fs.readFileSync(file))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    origin: `http://localhost:${server.address().port}${FOLDER}`,
    github: new FakeGitHub(),
    dir,
    stop: async () => {
      server.closeAllConnections()
      server.close()
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

export async function openBrowser(args = []) {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...args] })
    } catch (e) {
      if (!/is not found|Executable doesn't exist|isn't installed/i.test(e.message)) throw e
    }
  }
  throw new Error('These tests need Chrome or Edge to be installed.')
}

/** What Open Library would say about the books this test knows. */
function openLibrary(url, known) {
  const isbn = url.searchParams.get('bibkeys')?.replace('ISBN:', '')
  if (url.pathname === '/api/books') {
    const b = known[isbn]
    return b ? { ['ISBN:' + isbn]: { title: b.title, authors: [{ name: b.authors }], number_of_pages: b.pages, subjects: b.genre ? [{ name: b.genre }] : [] } } : {}
  }
  const q = url.searchParams.get('q') ?? ''
  return { docs: q.startsWith('isbn:') ? [] : Object.values(known).map((b) => ({ title: b.title, author_name: [b.authors], number_of_pages_median: b.pages })) }
}

/** A phone or a laptop. With `me` it is already in, as that reader. */
export async function openDevice(browser, shelf, { me, storage = {}, known = {}, ...options } = {}) {
  const localStorage = Object.entries({ ...(me ? { 'shelf-key': KEY, 'shelf-me': String(me) } : {}), ...storage }).map(([name, value]) => ({ name, value }))
  const context = await browser.newContext({ ...options, storageState: { cookies: [], origins: [{ origin: new URL(shelf.origin).origin, localStorage }] } })
  const github = async (route) => {
    if (context.offline || shelf.github.down === 'offline') return route.abort('internetdisconnected')
    const r = route.request()
    if (context.slow) await new Promise((done) => setTimeout(done, context.slow()))
    const a = shelf.github.answer({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() })
    await route.fulfill(a).catch(() => {})
  }
  await context.route('https://api.github.com/**', github)
  const elsewhere = { 'access-control-allow-origin': '*' }
  await context.route('https://openlibrary.org/**', (r) =>
    context.offline ? r.abort('internetdisconnected') : r.fulfill({ json: openLibrary(new URL(r.request().url()), known), headers: elsewhere }))
  await context.route('https://covers.openlibrary.org/**', (r) => r.fulfill({ status: 404, headers: elsewhere }))
  context.goOffline = async (off) => {
    context.offline = off
    await context.setOffline(off)
  }

  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.troubles = []
  page.on('pageerror', (e) => page.troubles.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of (401|404|409|503|0)|ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(m.text())) page.troubles.push(m.text())
  })
  return page
}

/** Waits until something has been saved on GitHub. */
export async function saved(shelf, test, what = 'a save') {
  for (let i = 0; i < 100; i++) {
    if (test([...shelf.github.files.entries()].map(([, text]) => text).join('\n'))) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error(`Waited five seconds for ${what}.`)
}
/** Has the page look for news now, instead of in twenty seconds. */
export const lookNow = (page) => page.evaluate(() => dispatchEvent(new Event('online')))

export async function picture(page, name) {
  if (!PICTURES) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(PICTURES, name + '.png') })
}
