// Runs the real program with the built site, and opens it in Edge or Chrome.
import path from 'node:path'
import { chromium } from 'playwright-core'
import { FROM_OUTSIDE, TestHome } from '../home.ts'

const dist = path.join(import.meta.dirname, '../../dist')
/** Set this to a folder to keep screenshots. */
const PICTURES = process.env.SHELF_PICTURES

export const startShelf = () => new TestHome().start(dist)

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

/**
 * A phone or a laptop. It is in the owner's own network, unless it comes from `outside`.
 * With `me` it already knows which reader it belongs to.
 */
export async function openDevice(browser, shelf, { me, outside = false, storage = {}, known = {}, ...options } = {}) {
  const localStorage = Object.entries({ ...(me ? { 'shelf-me': String(me) } : {}), ...storage }).map(([name, value]) => ({ name, value }))
  const context = await browser.newContext({
    ...options, storageState: { cookies: [], origins: [{ origin: new URL(shelf.origin).origin, localStorage }] },
    ...(outside ? { extraHTTPHeaders: FROM_OUTSIDE } : {}),
  })
  await context.route(shelf.origin + 'api/**', async (route) => {
    if (context.offline || context.homeAsleep) return route.abort('internetdisconnected')
    if (context.slow) await new Promise((done) => setTimeout(done, context.slow()))
    await route.continue().catch(() => {})
  })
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
