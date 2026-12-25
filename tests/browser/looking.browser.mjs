// The map, the timeline, and a book log with more than one list in it.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import writeExcel from 'write-excel-file/node'
import { fillShelf } from '../demo.mjs'
import { lookNow, openBrowser, openDevice, picture, saved, startShelf } from './helper.mjs'

/** Where the authors of the sample books are from, as far as this test's Wikidata knows. */
const FROM = { 'Jane Austen': 'GB', 'J. R. R. Tolkien': 'GB', 'Ursula K. Le Guin': 'US', 'Kazuo Ishiguro': 'JP', 'Peter Wohlleben': 'DE', 'Alexandre Dumas': 'FR' }
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }

let shelf, browser, page
before(async () => {
  shelf = await startShelf()
  fillShelf(shelf)
  browser = await openBrowser()
  page = await openDevice(browser, shelf, { me: 1, viewport: { width: 1280, height: 900 }, from: FROM })
  await page.goto(shelf.origin)
  await page.locator('.spine').first().waitFor()
})
after(async () => {
  await browser?.close()
  await shelf?.stop()
})
// A test that stopped half way shouldn't leave its panels in the way of the next.
afterEach(async () => {
  for (let i = 0; i < 4 && (await page.locator('dialog[open]').count()); i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
})
const open = async (name, p = page) => {
  await p.getByRole('navigation', { name: 'Other ways to look' }).getByRole('button', { name }).click()
  await p.getByRole('dialog').waitFor()
}
const close = async (p = page) => {
  await p.keyboard.press('Escape')
  await p.getByRole('dialog').waitFor({ state: 'detached' })
}
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
/** Asks axe about the open dialog. It goes in by the back door, so the page's own rules about scripts stay on. */
const fair = async (p, what) => {
  await p.waitForTimeout(400)
  const tools = await p.context().newCDPSession(p)
  await tools.send('Runtime.evaluate', { expression: axe })
  const found = await p.evaluate(async () => {
    const { violations } = await globalThis.axe.run([...document.querySelectorAll('dialog[open]')].at(-1), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] })
    return violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(', ')}`)
  })
  assert.deepEqual(found, [], what)
}

const _ = null
const day = (y, m, d) => ({ value: new Date(Date.UTC(y, m - 1, d)), type: Date, format: 'dd/mm/yyyy' })
const COUNTRIES = ['Poland', 'Czech Republic', 'Belgium', 'Cyprus', 'Israel', 'Yemen', 'Ireland', 'Algeria', 'Colombia', 'Pakistan', 'Malta', 'Singapore']
/** Laid out like a real one: groups of headings, the author under "Name", and what to read next on the right. */
const LOG = [
  [_, 'Timing', _, 'Book Details', _, _, _, 'Author Details', _, _, _, _, 'Series', _, 'TBR'],
  [_, 'Start Date', 'End Date', 'Book Title', 'Feelings', 'Rating', _, 'Name', 'Country', 'Publish Year', 'Format', 'Acquisition', 'Series', 'Series Name', _, 'Title', 'Author', 'Frrom', 'Date Added', _,
    ...['Mood', 'Card', 'Found By', 'Hours', 'Weather', 'Tea', 'Candle'].map((h) => h)],
  ...COUNTRIES.map((c, i) => [
    _, day(2024, i + 1, 1), day(2024, i + 1, 20), `Made Up Story ${i + 1}`, 'Like', 4, _, `Writer ${'ABCDEFGHIJKL'[i]}ndrews`, c, 1900 + i * 11, 'Audiobook', 'Libby', i % 3 ? 'No' : 1, i % 3 ? _ : `Saga ${i}`, _,
    `Future Story ${i + 1}`, `Hopeful ${'ABCDEFGHIJKL'[i]}uthor`, 'Friends', day(2025, 1, 1), false, ...Array(7).fill('x'),
  ]),
]

test('a log with a to-read list beside it brings in both, with the right authors', async () => {
  const file = path.join(shelf.dir, 'Log.xlsx')
  await writeExcel(LOG).toFile(file)
  await page.getByRole('button', { name: 'Bring in' }).click()
  await page.getByRole('button', { name: 'A book log' }).click()
  await page.locator('.drop input').setInputFiles(file)
  await page.getByText('Found 24 books in Log.xlsx').waitFor()
  assert.deepEqual((await page.locator('.sheet-picks label').allInnerTexts()).map((t) => t.trim()), ['Sheet1 (12)', 'TBR (12)'])
  assert.equal(await page.getByLabel('Meaning of Name').inputValue(), 'author')
  assert.equal(await page.getByLabel('Meaning of Country').inputValue(), 'country')
  assert.equal(await page.getByLabel('Meaning of Title', { exact: true }).inputValue(), 'title', 'both lists have titles')
  await page.getByText(/more columns that we’d leave out/).waitFor()
  await picture(page, 'log-two-lists')
  await fair(page, 'choosing columns')
  await page.getByLabel('Whose log is this?').selectOption({ label: 'Rowan' })
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByText('24 books to add.').waitFor()
  await page.getByRole('button', { name: 'Bring in 24 books' }).click()
  await page.getByText('24 books joined the shelf').waitFor()
})

test('the map asks where the other authors are from, and shows everyone', async () => {
  await open('Map')
  await page.getByText('Finding out where').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Japan 3' }).waitFor()
  // The second lot of answers can take a moment to show.
  await page.locator('.look-sum', { hasText: /^\d+ books by authors from 17 countries\.$/ }).waitFor()
  await page.getByRole('button', { name: 'Malta 1' }).waitFor()
  await page.getByRole('button', { name: /^Not sure where \d+/ }).waitFor()
  // What was looked up is saved together, in up to twenty seconds. This doesn't wait for that.
  await lookNow(page)
  await saved(shelf, (s) => s.includes('"country":"JP"'), 'the countries')
  assert.equal(page.context().asked.length, 2, 'authors are asked about in two goes, and only once')
  assert.ok(page.context().asked.every((q) => !q.includes('ndrews"')), 'authors the log knows about are not asked about')
  await picture(page, 'map')
  await fair(page, 'the map')
})

test('pointing at the map says what is there, and choosing a country shows its books', async () => {
  await open('Map')
  // The middle of Japan is water, so find some land first.
  const at = await page.locator('path[data-land="JP"]').evaluate((land) => {
    const { left, top, width, height } = land.getBoundingClientRect()
    for (let i = 0; i < 400; i++) {
      const [x, y] = [left + (((i % 20) + 0.5) / 20) * width, top + ((Math.floor(i / 20) + 0.5) / 20) * height]
      if (document.elementFromPoint(x, y) === land) return [x, y]
    }
  })
  await page.mouse.move(...at)
  await page.locator('.peek', { hasText: 'Japan' }).getByText('3 books').waitFor()
  await page.mouse.click(...at)
  await page.getByRole('heading', { name: 'Japan' }).waitFor()
  assert.equal(await page.locator('.peek').count(), 0)
  assert.equal(await page.locator('.covers li').count(), 3)
  await picture(page, 'map-country')
  await fair(page, 'a country')
  await page.locator('.covers').getByRole('button', { name: /^Klara and the Sun/ }).click()
  await page.getByText('Author from Japan').waitFor()
  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByLabel('Author’s country').selectOption({ label: 'United Kingdom' })
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.getByText('Author from United Kingdom').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.book-panel').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.place .covers li').count(), 2, 'the map keeps up')
  await page.getByRole('button', { name: 'Every country' }).click()
  await page.getByLabel('Whose books').selectOption({ label: 'Read by Rowan' })
  await page.getByRole('button', { name: 'Poland 1' }).waitFor()
  await close()
})

test('opening the map again asks nobody anything', async () => {
  const before = page.context().asked.length
  await open('Map')
  await page.waitForTimeout(800)
  assert.equal(page.context().asked.length, before)
  await close()
})

test('the timeline goes through the months, and through the centuries', async () => {
  await open('Timeline')
  await page.getByRole('heading', { name: /^2024/ }).waitFor()
  await picture(page, 'timeline-read')
  await fair(page, 'when we read them')
  await page.getByLabel('Whose books').selectOption({ label: 'Read by Rowan' })
  const march = page.locator('.time-row[data-row="2024-03"]')
  await march.getByRole('button', { name: /^Made Up Story 3 / }).waitFor()
  await march.getByText('20 Mar').first().waitFor()
  // Pointing and clicking at the strip goes there.
  const bars = page.locator('.bar')
  await bars.first().hover()
  await page.locator('.peek', { hasText: 'January 2024' }).waitFor()
  await bars.first().click()
  await page.waitForFunction(() => {
    const top = document.querySelector('[data-row="2024-01"]').getBoundingClientRect().top
    return top > 0 && top < innerHeight - 100
  })
  await page.getByRole('button', { name: 'When they were written' }).click()
  await page.getByRole('heading', { name: /^20th century/ }).waitFor()
  await page.getByLabel('Whose books').selectOption({ label: 'Every book' })
  await page.getByText('The oldest is from 1813, the newest from 2023.').waitFor()
  await page.getByRole('heading', { name: /^19th century/ }).waitFor()
  await page.getByText('without a year').waitFor()
  await picture(page, 'timeline-written')
  await fair(page, 'when they were written')
  await page.locator('.covers').getByRole('button', { name: /^Frankenstein/ }).click()
  await page.locator('.book-panel').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.book-panel').waitFor({ state: 'detached' })
  await close()
})

test('they fit on a phone, in the evening, without a connection', async () => {
  const phone = await openDevice(browser, shelf, { me: 2, ...PHONE, storage: { light: 'evening' }, from: FROM })
  await phone.goto(shelf.origin)
  await phone.locator('.spine').first().waitFor()
  await picture(phone, 'phone-shelf')
  await phone.context().goOffline(true)
  const fits = () => phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.panel-in')].every((p) => p.scrollWidth <= p.clientWidth))
  await open('Map', phone)
  await phone.getByRole('button', { name: 'Poland 1' }).waitFor()
  assert.ok(await fits(), 'the map fits')
  await picture(phone, 'phone-map')
  await fair(phone, 'the map on a phone')
  // A finger is wider than Cyprus.
  const at = await phone.locator('rect[data-land="CY"]').boundingBox()
  await phone.touchscreen.tap(at.x + 5, at.y + 5)
  await phone.getByRole('heading', { name: /Cyprus|Israel/ }).waitFor()
  await picture(phone, 'phone-country')
  await close(phone)
  await open('Timeline', phone)
  await phone.getByRole('heading', { name: /^2024/ }).waitFor()
  assert.ok(await fits(), 'the timeline fits')
  await picture(phone, 'phone-timeline')
  await fair(phone, 'the timeline on a phone')
  await phone.getByRole('button', { name: 'When they were written' }).click()
  assert.ok(await fits(), 'the centuries fit')
  await picture(phone, 'phone-written')
  await close(phone)
  assert.deepEqual(phone.troubles, [])
  await phone.context().close()
})

test('nothing went wrong behind the scenes', () => assert.deepEqual(page.troubles, []))
