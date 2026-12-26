// Genres, the books someone must have read before, and Goodreads both ways.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, afterEach, before, test } from 'node:test'
import { parseCsv } from '../../shared/csv.ts'
import { fillShelf } from '../demo.mjs'
import { fair, openBrowser, openDevice, picture, saved, startShelf } from './helper.mjs'

const series = [{
  name: 'The Lantern Road', author: 'Ada Finch', isbns: { Tidewater: ['9780306406157'] },
  books: [['1', 'Tidewater', 2010], ['2', 'Hollow Hill', 2012], ['3', 'Nightjar', 2015], ['4', 'Snowmelt', 2016], ['5', 'Saltmarsh', 2018], ['6', 'Marsh Light', 2020]],
}]
const FACTS = { startedOn: null, finishedOn: null, rating: null, note: null, times: null }
const add = (id, title, more = {}, authors = 'Ada Finch', readBy = []) => ({ do: 'add', id, at: Date.UTC(2024, 4, 1), by: 1, book: { title, authors, ...more }, home: false, readBy })
const road = (no, title, readBy) => add('road' + no, title, { series: 'The Lantern Road', seriesNo: String(no) }, 'Ada Finch', readBy)
const books = [
  road(1, 'Tidewater', []), road(2, 'Hollow Hill', [1, 2]), road(3, 'Nightjar', [1]), road(4, 'Snowmelt', [1]), road(5, 'Saltmarsh', []),
  add('pebble', 'Pebble', { genre: 'Sea shanties', isbn: '9780142410349' }, 'Bo Marsh', [1]),
  { do: 'reading', id: 'pebble', reader: 1, fields: { ...FACTS, status: 'read', rating: 9, finishedOn: '2024-06-14', note: 'Salty, "slow"' } },
]
let shelf, browser, page
before(async () => {
  shelf = await startShelf()
  fillShelf(shelf, books)
  browser = await openBrowser()
  page = await openDevice(browser, shelf, { me: 1, series, viewport: { width: 1280, height: 900 }, acceptDownloads: true })
  await page.goto(shelf.origin)
  await page.locator('.spine').first().waitFor()
})
after(async () => {
  await browser?.close()
  await shelf?.stop()
})
afterEach(async () => {
  for (let i = 0; i < 4 && (await page.locator('dialog[open]').count()); i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
})
const spine = (title) => page.locator('.spine', { hasText: title })
const edit = async (title) => {
  await spine(title).click()
  await page.getByRole('button', { name: 'Edit details' }).click()
}
const genre = () => page.getByRole('combobox', { name: 'Genre', exact: true }).or(page.getByRole('textbox', { name: 'Genre', exact: true }))

test('a genre is picked from a list, for one book or its whole series', async () => {
  await edit('Tidewater')
  assert.equal(await genre().evaluate((e) => e.tagName), 'SELECT')
  assert.equal(await genre().inputValue(), '')
  assert.deepEqual(await genre().locator('optgroup').evaluateAll((all) => all.map((g) => g.label)), ['Your own', 'Stories', 'True things'])
  await genre().locator('option', { hasText: 'Sea shanties' }).waitFor({ state: 'attached' })
  await genre().selectOption('Fantasy')
  assert.equal(await page.getByLabel('The same for all 5 books in the series').isChecked(), true)
  await picture(page, 'genre')
  await fair(page, 'the genres')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.locator('.book-top').getByText('Fantasy').waitFor()
  await saved(shelf, (text) => text.split('"genre":"Fantasy"').length === 6, 'five books of one genre')
})

test('one that isn’t on the list can be typed, and taking it out is an answer too', async () => {
  await edit('Hollow Hill')
  await genre().selectOption({ label: 'Something else…' })
  await genre().fill('Lighthouse stories')
  await page.getByLabel('The same for all 5 books').uncheck()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.locator('.book-top').getByText('Lighthouse stories').waitFor()
  await page.getByRole('button', { name: 'Edit details' }).click()
  assert.equal(await genre().inputValue(), 'Lighthouse stories', 'it is in the list now')
  await genre().selectOption('')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await saved(shelf, (text) => /"genre":""[^{}]*"title":"Hollow Hill"/.test(text), 'an empty genre')
  // The rest of the series is Fantasy, but this was taken out on purpose.
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('.book-top').getByText('Fantasy').count(), 0)
})

test('the rest of a series starts ticked only as far as you’ve read', async () => {
  await spine('Nightjar').click()
  await page.getByRole('button', { name: 'Add the whole series' }).click()
  const panel = page.locator('.series-panel')
  await panel.getByText('Book 4 is the last one read so far').waitFor()
  const ticked = async (title) => panel.locator('li', { hasText: title }).locator('input').isChecked()
  assert.deepEqual([await ticked('Tidewater'), await ticked('Saltmarsh'), await ticked('Marsh Light')], [true, false, false])
  await panel.getByRole('button', { name: 'Mark 1 book as read' }).waitFor()
  await picture(page, 'series-so-far')
})

test('having read the second to the fourth can count as having read the first', async () => {
  assert.equal(await spine('Tidewater').locator('.ribbon').count(), 0, 'not until you say so')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByLabel('When I’ve read a later book in a series').check()
  await page.getByText('Counted one more as read').waitFor()
  await picture(page, 'earlier')
  await fair(page, 'the settings')
  await page.keyboard.press('Escape')
  await spine('Tidewater').locator('.ribbon.cut-1.done').waitFor()
  assert.equal(await spine('Tidewater').locator('.ribbon.cut-2').count(), 0, 'the other reader never said so')
  assert.equal(await spine('Saltmarsh').locator('.ribbon').count(), 0, 'nor the fifth')
  // Changing your name doesn't change your mind.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Change' }).first().click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  assert.equal(await page.getByLabel('When I’ve read a later book in a series').isChecked(), true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.keyboard.press('Escape')
  await spine('Tidewater').locator('.ribbon.cut-1.done').waitFor({ state: 'detached' })
  await page.waitForTimeout(1500)
  assert.equal(await spine('Tidewater').locator('.ribbon').count(), 0, 'and it isn’t counted again')
})

const EXPORT = [
  'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies',
  '11,"Saltmarsh (The Lantern Road, #5)",Ada Finch,"Finch, Ada",,"=""""","=""""",4,4.5,Reed,Paperback,300,2018,2018,2024/08/02,2024/05/01,,,read,"Good<br/>and salty",,,1,0',
  '12,Shingle,Bo Marsh,"Marsh, Bo",,"=""""","=""""",0,4.1,Reed,Paperback,200,2021,2021,,2024/05/01,to-read,to-read (#1),to-read,,,,0,0',
].join('\n')
const dropped = { name: 'goodreads_library_export.csv', mimeType: 'text/csv', buffer: Buffer.from(EXPORT) }

test('a list from Goodreads comes in, whichever door it’s brought to', async () => {
  await page.getByRole('button', { name: 'Bring in' }).click()
  await page.getByRole('button', { name: /^Goodreads/ }).click()
  await picture(page, 'goodreads')
  await fair(page, 'Goodreads')
  await page.locator('.drop input').setInputFiles({ ...dropped, name: 'other.csv', buffer: Buffer.from('Title,Author\nEmma,Jane Austen\n') })
  await page.getByRole('alert').getByText('isn’t a list from Goodreads').waitFor()
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('button', { name: 'A book log' }).click()
  await page.locator('.drop input').setInputFiles(dropped)
  await page.getByText('1 book to add, 1 book you already have will be updated.').waitFor()
  await page.getByLabel('Whose Goodreads is this?').selectOption({ label: 'Wren' })
  await picture(page, 'goodreads-preview')
  await page.getByRole('button', { name: 'Bring in 2 books' }).click()
  await page.getByText('1 book joined the shelf').waitFor()
  await spine('Saltmarsh').click()
  const wren = page.locator('.reader-page', { hasText: 'Wren' })
  assert.equal(await wren.getByLabel('Notes').inputValue(), 'Good\nand salty')
  assert.equal(await wren.getByLabel('Finished').inputValue(), '2 August 2024')
  await page.locator('.places li', { hasText: 'Goodreads' }).getByRole('link', { name: 'Open' }).waitFor()
  assert.equal(await page.locator('.places li', { hasText: 'Goodreads' }).innerText().then((t) => t.replace(/\s+/g, ' ')), 'Goodreads Open')
})

test('your books go out in files that Goodreads can read', async () => {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Send to Goodreads' }).click()
  const out = page.locator('.to-goodreads')
  assert.equal(await out.getByLabel('Whose books?').inputValue(), '1')
  await out.getByRole('button', { name: 'Make a file with 6 books' }).click()
  const save = async (button) => {
    const [download] = await Promise.all([page.waitForEvent('download'), out.getByRole('button', { name: button }).click()])
    const [head, ...rows] = parseCsv(fs.readFileSync(await download.path(), 'utf8'))
    return { name: download.suggestedFilename(), rows: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))) }
  }
  const sure = await save('Save 1 book with an ISBN')
  assert.equal(sure.name, 'goodreads-wren-books.csv')
  assert.equal(sure.rows[0].Title, 'Pebble')
  assert.deepEqual([sure.rows[0]['My Rating'], sure.rows[0]['Date Read'], sure.rows[0]['My Review'], sure.rows[0]['Exclusive Shelf']], ['5', '2024/06/14', 'Salty, "slow"', 'read'])
  await picture(page, 'goodreads-out')
  await fair(page, 'the way to Goodreads')
  const rest = await save('Save 5 books without an ISBN')
  assert.deepEqual(rest.rows.map((r) => `${r.Title}: ${r.Bookshelves}`).sort(), ['Hollow Hill: read', 'Nightjar: read', 'Saltmarsh: read', 'Shingle: to-read', 'Snowmelt: read'])

  // The next time there is only news.
  await out.getByRole('button', { name: 'Start again' }).click()
  await out.getByRole('button', { name: 'Nothing new to send' }).waitFor()
  await out.getByLabel('Only what’s new').uncheck()
  await out.getByRole('button', { name: 'Make a file with 6 books' }).waitFor()
  // The other reader has their own list, and Tidewater isn't on it.
  await out.getByLabel('Whose books?').selectOption({ label: 'Rowan' })
  await out.getByRole('button', { name: 'Make a file with 1 book' }).waitFor()
})

test('nothing went wrong along the way', () => assert.deepEqual(page.troubles, []))
