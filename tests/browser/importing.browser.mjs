// Bringing books in from a spreadsheet, Libby and Kindle.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, test } from 'node:test'
import writeExcel from 'write-excel-file/node'
import { fillShelf } from '../demo.mjs'
import { fair, openBrowser, openDevice, picture, startShelf } from './helper.mjs'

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
  // The timeline says which library it came from, so nobody has to.
  await page.locator('.places').getByRole('button', { name: 'Hill Library', pressed: true }).waitFor()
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
    originType: i === 0 ? 'KINDLE_UNLIMITED' : i % 20 === 0 ? 'KINDLE_PLUS' : 'PURCHASE', percentageRead: i === 0 ? 40 : 0, productUrl: '', webReaderUrl: '',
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

/** A pretend Content Library, answering the way the real page's own requests are answered. */
async function contentLibrary(now, back, { refuses = false, ignores = false } = {}) {
  const bookmark = await page.locator('a.bookmark').getAttribute('href')
  const amazon = await page.context().newPage()
  const asked = []
  await amazon.route('https://www.amazon.com/**', (r) => {
    if (!r.request().url().endsWith('/ajax')) return r.fulfill({ contentType: 'text/html', body: '<h1>Content Library</h1><script>var csrfToken = "pretend/token+1="</script>' })
    const form = new URLSearchParams(r.request().postData())
    const want = JSON.parse(form.get('activityInput'))
    asked.push([form.get('activity'), form.get('csrfToken'), want.itemStatusList.join()].join(' '))
    const returned = want.itemStatusList.includes('Expired')
    if (returned && refuses) return r.fulfill({ status: 400, body: 'no' })
    // Asked for only the active ones, Amazon may send the old loans as well.
    const all = returned || ignores ? [...now, ...back] : now
    const { startIndex, batchSize } = want.fetchCriteria
    // Neither of these two flags can be trusted on the real page.
    return r.fulfill({ json: { success: false, GetContentOwnershipData: { hasMoreItems: false, numberOfItems: all.length, items: all.slice(startIndex, startIndex + batchSize) } } })
  })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://www.amazon.com' })
  await amazon.goto('https://www.amazon.com/hz/mycd/digital-console/contentlist/booksAll/dateDsc/')
  await amazon.evaluate(decodeURIComponent(bookmark.slice('javascript:'.length)))
  return { amazon, asked }
}
/** Asked for "KindleUnlimited", the real page answers "Ku", and calls a loan that has gone back "Revoked". */
const kindleItem = (asin, title, originType = 'Ku', more = {}) => ({
  asin, title, originType, statusFromPlatformSearch: 'Active', authors: 'Some Writer', bookProducerDetails: [{ role: 'author', name: 'Some Writer' }], productImage: '', readStatus: 'UNREAD', ...more,
})

test('the Kindle bookmark brings in every loan that has gone back', async () => {
  const now = Array.from({ length: 120 }, (_, i) => kindleItem('B0NOW' + i, 'Held Book ' + (i + 1), i < 20 ? 'Ku' : 'Purchase'))
  const gone = { statusFromPlatformSearch: 'Revoked' }
  const back = [
    ...Array.from({ length: 230 }, (_, i) => kindleItem('B0BACK' + i, 'Returned Book ' + (i + 1), 'Ku', gone)),
    kindleItem('B0REFUND', 'A Refunded Book', 'Purchase', gone), kindleItem('B0LIBRARY', 'A Library Book', 'PublicLibraryLending', gone),
    // One was borrowed before and is on loan again. For another, a sample is still there.
    kindleItem('B0NOW0', 'Held Book 1', 'Ku', gone), kindleItem('B0BACK0', 'Returned Book 1', 'Sample'),
  ]
  await bringIn('Kindle and Kindle Unlimited')
  const { amazon, asked } = await contentLibrary(now, back)
  await amazon.getByText('120 books now, 20 from Kindle Unlimited. Plus 230 loans you’ve returned.').waitFor()
  assert.deepEqual(asked, [...Array(2).fill('GetContentOwnershipData pretend/token+1= Active'), ...Array(8).fill('GetContentOwnershipData pretend/token+1= Active,Expired')])
  await amazon.getByRole('button', { name: 'Copy my list' }).click()
  await amazon.getByText('Copied.').waitFor()
  await amazon.close()

  await page.bringToFront()
  const start = await count()
  await page.getByRole('button', { name: 'Paste my list' }).click()
  // The bought ones were left out last time, so they are again.
  await page.getByText('250 books to add.').waitFor()
  await page.getByLabel('Include books bought on Kindle').check()
  await page.getByText('350 books to add.').waitFor()
  await page.getByLabel('Include books bought on Kindle').uncheck()
  await page.getByText('250 books to add.').waitFor()
  await picture(page, 'kindle-history')
  const status = page.getByLabel('Status of Returned Book 1', { exact: true })
  assert.equal(await status.inputValue(), 'read')
  assert.equal(await page.getByLabel('Status of Held Book 1', { exact: true }).inputValue(), '')
  await page.getByLabel('Count returned books as read').uncheck()
  assert.equal(await status.inputValue(), '')
  await page.getByLabel('Count returned books as read').check()
  await page.getByRole('button', { name: 'Bring in 250 books' }).click()
  await page.getByText('250 books joined the shelf').waitFor()
  assert.equal(await count(), start + 250)
  await page.getByLabel('Search the shelf').fill('Returned Book 230')
  await page.getByRole('button', { name: /^Returned Book 230 .*Read by Wren/ }).click()
  await page.getByText('Kindle Unlimited, borrowed before').waitFor()
  await page.keyboard.press('Escape')
  await page.getByLabel('Search the shelf').fill('')
})

test('the Kindle bookmark counts how often a book was borrowed', async () => {
  await bringIn('Kindle and Kindle Unlimited')
  const on = (acquiredDate, more = { statusFromPlatformSearch: 'Revoked' }) => ({ acquiredDate, ...more })
  const now = [kindleItem('B0AGAIN', 'On Loan Again', 'Ku', on('March 1, 2026', {})), kindleItem('B0FIRST', 'First Time', 'Ku', on('March 2, 2026', {}))]
  const back = [
    ...['May 4, 2023', 'June 9, 2024', 'July 1, 2025'].map((d) => kindleItem('B0LOVED', 'Much Loved', 'Ku', on(d))),
    // The very same loan is listed twice, and that isn't borrowing it twice.
    ...Array(2).fill(kindleItem('B0ONCE', 'Only The Once', 'Ku', on('May 4, 2023'))),
    kindleItem('B0AGAIN', 'On Loan Again', 'Ku', on('April 5, 2024')),
    kindleItem('B0STAMP', 'By The Clock', 'Ku', { acquiredTime: 1700000000000, statusFromPlatformSearch: 'Revoked' }), kindleItem('B0STAMP', 'By The Clock', 'Ku', { acquiredTime: 1730000000000, statusFromPlatformSearch: 'Revoked' }),
  ]
  const { amazon } = await contentLibrary(now, back)
  await amazon.getByText('2 books now, 2 from Kindle Unlimited. Plus 3 loans you’ve returned. You borrowed 3 of them more than once.').waitFor()
  await amazon.getByRole('button', { name: 'Copy my list' }).click()
  await amazon.getByText('Copied.').waitFor()
  await amazon.close()
  await page.bringToFront()
  await page.getByRole('button', { name: 'Paste my list' }).click()
  await page.getByText('You borrowed 3 more than once. Count each time as another read').waitFor()
  await page.locator('.preview-list li', { hasText: 'Much Loved' }).getByText('borrowed 3 times').waitFor()
  await picture(page, 'kindle-again')
  assert.equal(await page.getByLabel('Status of On Loan Again').inputValue(), 'read')
  assert.equal(await page.getByLabel('Status of First Time').inputValue(), '')
  await page.getByRole('button', { name: 'Bring in 5 books' }).click()
  await page.getByText('5 books joined the shelf').waitFor()
  for (const [title, says] of [['Much Loved', 'Read 3 times'], ['On Loan Again', 'Read once'], ['Only The Once', 'Read once'], ['By The Clock', 'Read twice']]) {
    await page.getByRole('button', { name: new RegExp('^' + title) }).click()
    await page.locator('.reader-page', { hasText: 'Wren' }).getByText(says, { exact: true }).waitFor()
    await page.keyboard.press('Escape')
  }
})

test('what you took away stays away when Kindle comes in again', async () => {
  const list = (borrowed) => JSON.stringify({ v: 4, items: ['Taken Off Tale', 'Unmarked Tale', 'Left Out Tale'].map((title, i) => kindleItem('B0STAY' + i, title, 'Ku', { returned: true, borrowed })) })
  const paste = async (borrowed) => {
    await bringIn('Kindle and Kindle Unlimited')
    await page.getByLabel('Or paste it in here').fill(list(borrowed))
  }
  const spine = (title) => page.getByRole('button', { name: new RegExp('^' + title) })
  const start = await count()
  await paste(1)
  await page.getByText('3 books to add.').waitFor()
  await page.getByLabel('Bring in Left Out Tale').uncheck()
  await page.getByRole('button', { name: 'Bring in 2 books' }).click()
  await page.getByText('2 books joined the shelf').waitFor()
  await spine('Unmarked Tale').click()
  await page.locator('.reader-page', { hasText: 'Wren' }).getByRole('button', { name: 'Read', exact: true }).click()
  await page.locator('.reader-page', { hasText: 'Wren' }).getByText('Read once').waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await spine('Taken Off Tale').click()
  await page.getByRole('button', { name: 'Take off the shelf' }).click()
  await spine('Taken Off Tale').waitFor({ state: 'detached' })
  assert.equal(await count(), start + 1)

  await paste(2)
  await page.getByText('One book you took off the shelf stays off.').waitFor()
  await page.getByText('left out last time').waitFor()
  assert.equal(await page.getByLabel('Bring in Left Out Tale').isChecked(), false)
  await page.getByText('you took its mark away').waitFor()
  assert.equal(await page.getByLabel('Status of Unmarked Tale').inputValue(), '')
  assert.equal(await page.getByLabel('Bring in Taken Off Tale').count(), 0)
  await page.getByRole('button', { name: 'See which' }).click()
  await page.getByRole('button', { name: 'Put back Taken Off Tale' }).waitFor()
  await picture(page, 'kindle-stays-off')
  await fair(page, 'the books that stay off')
  await page.getByRole('button', { name: 'Bring in 1 book' }).click()
  await page.getByText('The shelf is up to date').waitFor()
  assert.equal(await count(), start + 1)
  await page.getByRole('button', { name: /^Unmarked Tale(?!.*Read by Wren)/ }).waitFor()
  assert.equal(await spine('Taken Off Tale').count(), 0)

  // The list is in Settings, with a way back.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('heading', { name: 'Taken off the shelf' }).waitFor()
  await page.getByRole('button', { name: 'Put back Taken Off Tale' }).click()
  await page.getByRole('heading', { name: 'Taken off the shelf' }).waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Taken Off Tale.*Read by Wren/ }).waitFor()
  assert.equal(await count(), start + 2)
})

test('the Kindle bookmark knows an old loan even when Amazon lists it with the current ones', async () => {
  await bringIn('Kindle and Kindle Unlimited')
  const back = Array.from({ length: 554 }, (_, i) => kindleItem('B0OLD' + i, 'Old Loan ' + i, 'Ku', { statusFromPlatformSearch: 'Revoked' }))
  const { amazon } = await contentLibrary(Array.from({ length: 20 }, (_, i) => kindleItem('B0NEW' + i, 'New Loan ' + i)), back, { ignores: true })
  await amazon.getByText(/^20 books now, 20 from Kindle Unlimited\. Plus 554 loans you’ve returned\.$/).waitFor()
  await amazon.close()
  await page.bringToFront()
  await page.keyboard.press('Escape')
})

test('the Kindle bookmark says so when Amazon won’t list the returned ones', async () => {
  await bringIn('Kindle and Kindle Unlimited')
  const { amazon } = await contentLibrary([kindleItem('B0ONE', 'Only One')], [], { refuses: true })
  await amazon.getByText('1 book now, 1 from Kindle Unlimited. Amazon wouldn’t list the ones you’ve returned (Amazon said 400). If that’s not right, these are Amazon’s own words for them: Ku Active 1.').waitFor()
  await amazon.close()
  await page.bringToFront()

  // If Amazon ever renames it again, the reader can say which ones are loans.
  await page.getByLabel('Or paste it in here').fill(JSON.stringify({ v: 2, items: [kindleItem('B0NEW', 'Newly Named', 'Bookflix', { returned: true })] }))
  await page.getByText('No Kindle Unlimited loans were found in this list.').waitFor()
  await page.getByLabel('The book Amazon marks “Bookflix” is a Kindle Unlimited loan').check()
  await page.getByText('1 book to add.').waitFor()
  await page.keyboard.press('Escape')
})

test('nothing went wrong behind the scenes', () => assert.deepEqual(page.troubles, []))
