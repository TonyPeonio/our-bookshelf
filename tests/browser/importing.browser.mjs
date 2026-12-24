// Bringing books in from a spreadsheet, Libby and Kindle.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, test } from 'node:test'
import writeExcel from 'write-excel-file/node'
import { fillShelf } from '../demo.mjs'
import { openBrowser, openDevice, picture, startShelf } from './helper.mjs'

let shelf, browser, page
before(async () => {
  shelf = await startShelf()
  fillShelf(shelf)
  browser = await openBrowser()
  page = await openDevice(browser, shelf, { me: 1, viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] })
  await page.goto(shelf.origin)
  await page.locator('.spine').first().waitFor()
})
after(async () => {
  await browser?.close()
  await shelf?.stop()
})
const count = async () => parseInt(await page.locator('.count').innerText(), 10)
const bringIn = async (door) => {
  await page.getByRole('button', { name: 'Bring in' }).click()
  await page.getByRole('button', { name: door }).click()
}

const log = async (rows, name = 'Book Log 2026.xlsx') => {
  const file = path.join(shelf.dir, name)
  await writeExcel(rows).toFile(file)
  return file
}
const day = (y, m, d) => ({ value: new Date(Date.UTC(y, m - 1, d)), type: Date, format: 'dd/mm/yyyy' })
const HEAD = [{ value: 'My book log!', fontWeight: 'bold' }]
const COLUMNS = ['#', 'Book Title', 'Written By', 'Date Finished', 'Rating', 'Format', 'Thoughts']
const ROWS = [
  [1, 'Piranesi', 'Susanna Clarke', day(2026, 1, 9), 5, 'Hardback', 'The best house.'],
  [2, 'The Cartographers', 'Shepherd, Peng', day(2026, 2, 14), 3.5, 'Library ebook', null],
  [3, 'A Half-Built Garden', 'Ruthanna Emrys', day(2026, 3, 1), 4, 'Paperback', 'Lend to Rowan'],
]

test('an Excel log is understood without being told much', async () => {
  const start = await count()
  await bringIn('A book log')
  await page.locator('.drop input').setInputFiles(await log([HEAD, [], COLUMNS, ...ROWS]))
  await page.getByText('Found 3 books in Book Log 2026.xlsx').waitFor()
  assert.equal(await page.getByLabel('Meaning of Book Title').inputValue(), 'title')
  assert.equal(await page.getByLabel('Meaning of Written By').inputValue(), 'author')
  assert.equal(await page.getByLabel('Meaning of #').inputValue(), '', 'a column that counts the rows is left out')
  await picture(page, 'log-columns')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByText('2 books to add, 1 book you already have will be updated.').waitFor()
  await picture(page, 'log-preview')
  await page.getByRole('button', { name: 'Bring in 3 books' }).click()
  await page.getByText('2 books joined the shelf').waitFor()
  assert.equal(await count(), start + 2)
  await page.locator('.spine', { hasText: 'The Cartographers' }).click()
  const wren = page.locator('.reader-page', { hasText: 'Wren' })
  assert.equal(await wren.getByLabel('Finished').inputValue(), '14 February 2026')
  await page.locator('.book-author', { hasText: 'Peng Shepherd' }).waitFor()
  await page.keyboard.press('Escape')
})

test('the same log again changes nothing, and a new row adds one book', async () => {
  const start = await count()
  await bringIn('A book log')
  await page.locator('.drop input').setInputFiles(await log([HEAD, [], COLUMNS, ...ROWS, [4, 'The Goblin Emperor', 'Katherine Addison', null, null, 'Kindle', null]]))
  await page.getByText('1 book to add, 3 books unchanged.').waitFor()
  await page.getByRole('button', { name: 'Bring in 1 book' }).click()
  await page.getByText('1 book joined the shelf').waitFor()
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await page.locator('.spine', { hasText: 'The Goblin Emperor' }).waitFor({ state: 'detached' })
  assert.equal(await count(), start)
})

test('a log with a column for each reader gives each of them their own ribbon', async () => {
  const start = await count()
  await bringIn('A book log')
  await page.locator('.drop input').setInputFiles(
    await log([['Book', 'Author', 'Wren', 'Rowan'], ['Ella Minnow Pea', 'Mark Dunn', 'x', 'x'], ['The Wee Free Men', 'Terry Pratchett', null, 'x']], 'Ours.xlsx'),
  )
  await page.getByText('Found 2 books in Ours.xlsx').waitFor()
  const meaning = page.getByLabel('Meaning of Rowan')
  assert.equal(await meaning.locator('option:checked').innerText(), 'Read by Rowan')
  await picture(page, 'log-each')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByText('2 books to add').waitFor()
  await picture(page, 'log-each-preview')
  assert.equal(await page.getByText('have it', { exact: true }).count(), 0, 'a book being added now is not one you have')
  await page.getByRole('button', { name: 'Bring in 2 books' }).click()
  await page.getByRole('button', { name: /^Ella Minnow Pea .*Read by Wren and Rowan/ }).waitFor()
  assert.equal(await count(), start + 2)
  await page.getByRole('button', { name: /^The Wee Free Men .*Read by Rowan/ }).waitFor()
})

test('files that are not spreadsheets are turned away kindly', async () => {
  await bringIn('A book log')
  await page.locator('.drop input').setInputFiles({ name: 'log.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('hello there') })
  await page.getByRole('alert').getByText("doesn't look like a spreadsheet").waitFor()
  await page.keyboard.press('Escape')
})

const loan = (n, title, author, isbn, when, activity, format) => ({
  title: { text: title, url: `https://share.libbyapp.com/title/${n}` }, author, isbn, timestamp: when, activity,
  details: activity === 'Borrowed' ? '21 days' : '', library: { text: 'Hill Library' }, cover: { format, url: '' },
})
const LIBBY = {
  version: 1,
  timeline: [
    loan(1, 'The Cartographers', 'Peng Shepherd', '9780062910691', Date.parse('2026-02-15T12:00:00Z'), 'Returned', 'ebook'),
    loan(1, 'The Cartographers', 'Peng Shepherd', '9780062910691', Date.parse('2026-02-01T12:00:00Z'), 'Borrowed', 'ebook'),
    loan(2, 'Nettle & Bone', 'T. Kingfisher', '9781250244048', Date.now() - 2 * 86400000, 'Borrowed', 'audiobook'),
  ],
}

test('a Libby timeline link brings in loans', async () => {
  shelf.timeline = async () => {
    await new Promise((done) => setTimeout(done, 400))
    return JSON.stringify(LIBBY)
  }
  await bringIn('Libby')
  await picture(page, 'libby')
  await page.getByLabel('Timeline link').fill('https://share.libbyapp.com/data/0000/libbytimeline-all-loans.json')
  await page.getByRole('button', { name: 'Fetch' }).click()
  await page.getByText('Asking Libby').waitFor()
  await page.getByText('1 book to add, 1 book you already have will be updated.').waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Bring in 2 books' }).click()
  await page.getByText('1 book joined the shelf').waitFor()
  await page.locator('.spine', { hasText: 'Nettle & Bone' }).click()
  await page.locator('.places li', { hasText: 'Libby' }).waitFor()
  await picture(page, 'libby-book')
  await page.keyboard.press('Escape')
  await bringIn('Libby')
  assert.match(await page.getByLabel('Timeline link').inputValue(), /^https:\/\/share\.libbyapp\.com\//, 'the link is remembered')
  await page.keyboard.press('Escape')
})

test('the Kindle bookmark reads a library page by page and marks Kindle Unlimited', async () => {
  await bringIn('Kindle and Kindle Unlimited')
  await picture(page, 'kindle')
  const bookmark = await page.locator('a.bookmark').getAttribute('href')
  assert.match(bookmark, /^javascript:/)

  // A pretend Amazon, answering the way the real library page's own requests are answered.
  const context = page.context()
  const amazon = await context.newPage()
  const rows = Array.from({ length: 60 }, (_, i) => ({
    asin: `B0TEST${String(i).padStart(4, '0')}`, title: `Pretend Kindle Book ${i + 1}`, authors: ['Writer, Some:'], resourceType: 'EBOOK',
    originType: i === 0 ? 'KINDLE_UNLIMITED' : i % 20 === 0 ? 'KINDLE_PLUS' : i === 7 ? 'PRIME' : 'PURCHASE', percentageRead: i === 0 ? 40 : 0, productUrl: '', webReaderUrl: '',
  }))
  await amazon.route('https://read.amazon.com/**', (r) => {
    const url = new URL(r.request().url())
    if (!url.pathname.endsWith('/search')) return r.fulfill({ contentType: 'text/html', body: '<h1>Kindle library</h1>' })
    const from = Number(url.searchParams.get('paginationToken') ?? 0)
    return r.fulfill({ json: { itemsList: rows.slice(from, from + 50), paginationToken: from + 50 < rows.length ? String(from + 50) : null } })
  })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://read.amazon.com' })
  await amazon.goto('https://read.amazon.com/kindle-library')
  await amazon.evaluate(decodeURIComponent(bookmark.slice('javascript:'.length)))
  await amazon.getByText('60 books, 3 from Kindle Unlimited.').waitFor()
  await amazon.getByRole('button', { name: 'Copy my list' }).click()
  await amazon.getByText('Copied.').waitFor()
  await amazon.close()

  await page.bringToFront()
  await page.getByRole('button', { name: 'Paste my list' }).click()
  await page.getByText('60 books to add.').waitFor()
  await page.getByLabel('Include books bought on Kindle').uncheck()
  await page.getByText('3 books to add.').waitFor()
  // A word we don't know is left to the reader.
  const prime = page.getByLabel('The book Amazon marks “PRIME” is a Kindle Unlimited loan')
  await prime.check()
  await page.getByText('4 books to add.').waitFor()
  await picture(page, 'kindle-preview')
  await prime.uncheck()
  await page.getByText('3 books to add.').waitFor()
  await page.getByRole('button', { name: 'Bring in 3 books' }).click()
  await page.getByText('3 books joined the shelf').waitFor()
  const show = page.locator('.tools select').first()
  await show.selectOption({ label: await show.locator('option', { hasText: /Unlimited/ }).textContent() })
  await page.getByText(/^Showing 3 of/).waitFor()
})

test('the Kindle bookmark asks for the loans by either name when the books aren’t marked', async () => {
  await bringIn('Kindle and Kindle Unlimited')
  const bookmark = await page.locator('a.bookmark').getAttribute('href')
  await page.keyboard.press('Escape')
  const amazon = await page.context().newPage()
  const rows = Array.from({ length: 9 }, (_, i) => ({ asin: 'B0PLAIN' + i, title: 'Plain Book ' + i, authors: [] }))
  await amazon.route('https://read.amazon.com/**', (r) => {
    const url = new URL(r.request().url())
    if (!url.pathname.endsWith('/search')) return r.fulfill({ contentType: 'text/html', body: '<h1>Kindle library</h1>' })
    // The old name is ignored, so everything comes back.
    return r.fulfill({ json: { itemsList: url.searchParams.get('originType') === 'KINDLE_PLUS' ? rows.slice(0, 2) : rows, paginationToken: null } })
  })
  await amazon.goto('https://read.amazon.com/kindle-library')
  await amazon.evaluate(decodeURIComponent(bookmark.slice('javascript:'.length)))
  await amazon.getByText('9 books, 2 from Kindle Unlimited.').waitFor()
  await amazon.close()
})

test('nothing went wrong behind the scenes', () => assert.deepEqual(page.troubles, []))
