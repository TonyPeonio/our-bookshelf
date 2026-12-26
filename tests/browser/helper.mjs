// Serves the built site from a folder, the way GitHub Pages does, and opens it in Edge or Chrome.
// The program that saves the books is the real one too, but it runs right here.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { TestHome } from '../home.ts'

const dist = path.join(import.meta.dirname, '../../dist')
const FOLDER = '/our-bookshelf/'
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', wasm: 'application/wasm', woff2: 'font/woff2', woff: 'font/woff', webmanifest: 'application/manifest+json' }
/** Where the built site thinks the books are saved. */
const BOOKS = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../shelf.config.json'), 'utf8')).books
/** Set this to a folder to keep screenshots. */
const PICTURES = process.env.SHELF_PICTURES

export async function startShelf() {
  const home = new TestHome()
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x')
    const file = path.join(dist, pathname.slice(FOLDER.length) || 'index.html')
    if (!pathname.startsWith(FOLDER) || !file.startsWith(dist) || !fs.existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(fs.readFileSync(file))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  home.site = `http://localhost:${server.address().port}`
  return Object.assign(home, {
    origin: home.site + FOLDER,
    dir: fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-test-')),
    async stop() {
      server.closeAllConnections()
      server.close()
      fs.rmSync(this.dir, { recursive: true, force: true })
    },
  })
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
function openLibrary(url, known, series, editions) {
  const titled = Object.keys(editions)
  if (url.pathname.startsWith('/works/')) return { entries: editions[titled[parseInt(url.pathname.slice(9), 10)]]?.entries ?? [] }
  const isbn = url.searchParams.get('bibkeys')?.replace('ISBN:', '')
  if (url.pathname === '/api/books') {
    const b = known[isbn]
    return b ? { ['ISBN:' + isbn]: { title: b.title, authors: [{ name: b.authors }], number_of_pages: b.pages, subjects: b.genre ? [{ name: b.genre }] : [] } } : {}
  }
  const q = url.searchParams.get('q') ?? ''
  const at = q.startsWith('title:') ? titled.findIndex((t) => q.startsWith(`title:"${t}"`)) : -1
  if (at >= 0) return { docs: [{ key: `/works/OL${at}W`, title: titled[at], author_name: [editions[titled[at]].author] }] }
  if (/^(series_key|author|title):/.test(q)) {
    // It only knows some of the books, and one of them by a boxed set.
    const doc = (s, [no, title, year]) => ({ title, author_name: [s.author], isbn: s.isbns?.[title], first_publish_year: year, series_key: ['OL1L'], series_name: [s.name], series_position: [no], language: ['eng'] })
    const docs = series.flatMap((s) => (q.startsWith('series_key') || q.includes(s.author) ? [...s.books.slice(0, 2).map((b) => doc(s, b)), doc(s, ['1-3', s.name + ' Box Set', 2020]), ...(q.startsWith('series_key') ? [] : (s.others ?? []).map((title) => ({ title, author_name: [s.author], language: ['eng'] })))] : []))
    return { docs: (q.startsWith('title') ? docs.filter((d) => q.includes(d.title)) : docs).map((d) => ({ key: '/works/OLnoneW', ...d })) }
  }
  return { docs: q.startsWith('isbn:') ? [] : Object.values(known).map((b) => ({ title: b.title, author_name: [b.authors], number_of_pages_median: b.pages })) }
}

/** A phone or a laptop. With `me` it is already in, as that reader. `from` is where Wikidata says authors are from, `series` what it knows of those, and `editions` what is printed in some books. */
export async function openDevice(browser, shelf, { me, storage = {}, known = {}, from = {}, series = [], editions = {}, ...options } = {}) {
  const localStorage = Object.entries({ ...(me ? { 'shelf-key': shelf.key, 'shelf-me': String(me) } : {}), ...storage }).map(([name, value]) => ({ name, value }))
  const context = await browser.newContext({ ...options, storageState: { cookies: [], origins: [{ origin: shelf.site, localStorage }] } })
  await context.route(BOOKS + '/**', async (route) => {
    // Whether it can be reached is settled when it's asked, however long it takes to find out.
    const away = context.offline || context.shelfAway
    if (context.slow) await new Promise((done) => setTimeout(done, context.slow()))
    if (away) return route.abort('internetdisconnected').catch(() => {})
    const r = route.request()
    const a = await shelf.answer(new Request(r.url(), { method: r.method(), headers: { ...r.headers(), origin: shelf.site }, body: r.postData() ?? undefined }))
    await route.fulfill({ status: a.status, headers: Object.fromEntries(a.headers), body: Buffer.from(await a.arrayBuffer()) }).catch(() => {})
  })
  const elsewhere = { 'access-control-allow-origin': '*' }
  await context.route('https://openlibrary.org/**', (r) =>
    context.offline ? r.abort('internetdisconnected') : r.fulfill({ json: openLibrary(new URL(r.request().url()), known, series, editions), headers: elsewhere }))
  await context.route('https://query.wikidata.org/**', async (r) => {
    if (context.offline) return r.abort('internetdisconnected')
    const asked = new URLSearchParams(r.request().postData()).get('query')
    if (asked.includes('wdt:P179')) {
      ;(context.askedSeries ??= []).push(asked)
      const parts = series.filter((s) => s.wiki !== false && asked.includes(`"${s.author}"@en`)).flatMap((s) => s.books.map(([no, title, year], i) =>
        ({ name: { value: s.author }, s: { value: s.name }, series: { value: s.name }, part: { value: s.name + i }, title: { value: title }, ...(no && { no: { value: no } }), ...(year && { year: { value: String(year) } }) })))
      return r.fulfill({ json: { results: { bindings: parts } }, headers: elsewhere })
    }
    ;(context.asked ??= []).push(asked)
    const bindings = Object.entries(from).filter(([name]) => asked.includes(`"${name}"@en`)).map(([name, code], i) =>
      ({ name: { value: name }, who: { value: 'Q' + i }, known: { value: '9' }, writes: { value: '1' }, citizen: { value: code }, born: { value: '' } }))
    return r.fulfill({ json: { results: { bindings } }, headers: elsewhere })
  })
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
    if (m.type() === 'error' && !/status of (401|404|409|422|0)|ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(m.text())) page.troubles.push(m.text())
  })
  return page
}

/** Waits until something has been saved. */
export async function saved(shelf, test, what = 'a save') {
  for (let i = 0; i < 100; i++) {
    if (test(shelf.shelf)) return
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

const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
/** Asks axe about the open dialog. It goes in by the back door, so the page's own rules about scripts stay on. */
export const fair = async (p, what) => {
  await p.waitForTimeout(400)
  const tools = await p.context().newCDPSession(p)
  await tools.send('Runtime.evaluate', { expression: axe })
  const found = await p.evaluate(async () => {
    const { violations } = await globalThis.axe.run([...document.querySelectorAll('dialog[open]')].at(-1), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] })
    return violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(', ')}`)
  })
  assert.deepEqual(found, [], what)
}
