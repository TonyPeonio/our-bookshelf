// Setting up, scanning, searching, editing, and two people on one shelf.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { drawBarcode, toFilm, toPng } from './barcode.mjs'
import { lookNow, openBrowser, openDevice, picture, saved, startShelf } from './helper.mjs'

const known = {
  9780593135204: { title: 'Project Hail Mary', authors: 'Andy Weir', isbn: '9780593135204', pages: 476, genre: 'Science Fiction' },
  9780142410349: { title: 'The Secret Garden', authors: 'Frances Hodgson Burnett', isbn: '9780142410349', pages: 331 },
  9780547928227: { title: 'The Hobbit', authors: 'J.R.R. Tolkien', isbn: '9780547928227', pages: 300 },
}
let shelf, browser, one, two
before(async () => {
  shelf = await startShelf()
  const film = path.join(shelf.dir, 'barcode.y4m')
  fs.writeFileSync(film, toFilm(drawBarcode('9780593135204')))
  browser = await openBrowser([`--use-file-for-fake-video-capture=${film}`])
  one = await openDevice(browser, shelf, { known, viewport: { width: 1280, height: 860 }, permissions: ['camera', 'clipboard-read', 'clipboard-write'] })
  two = await openDevice(browser, shelf, { known, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
})
after(async () => {
  await browser?.close()
  await shelf?.stop()
})
const spine = (page, title) => page.locator('.spine', { hasText: title })
const focused = () => one.evaluate(() => document.activeElement.getAttribute('aria-label'))

test('the first visitor puts up the shelf, with nothing to sign up for', async () => {
  await one.goto(shelf.origin)
  await one.getByLabel('Name', { exact: true }).nth(0).fill('Wren')
  await one.getByLabel('Name', { exact: true }).nth(1).fill('Rowan')
  await one.getByLabel('Name for the shelf').fill('Fern Cottage')
  await one.getByRole('group', { name: 'The other reader: ribbon' }).getByRole('button', { name: 'honey' }).click()
  await picture(one, 'welcome')
  await one.getByRole('button', { name: 'Put up the shelf' }).click()
  await one.getByRole('heading', { name: 'Fern Cottage' }).waitFor()
  await one.getByText('All this lovely empty space.').waitFor()
  await picture(one, 'empty')
})

test('the camera reads a barcode once', async () => {
  await one.getByRole('button', { name: 'Scan', exact: true }).click()
  await one.locator('.added li.added', { hasText: 'Project Hail Mary' }).waitFor({ timeout: 25000 })
  await one.waitForTimeout(1500)
  assert.equal(await one.locator('.added li').count(), 1)
  await picture(one, 'scan')
})

test('a photo of a barcode works, and so does typing the number', async () => {
  const photo = one.locator('input[type=file][capture]')
  await photo.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: toPng(drawBarcode('9780142410349', 1600, 1200)) })
  await one.locator('.added li.added', { hasText: 'The Secret Garden' }).waitFor()
  await one.getByLabel('Or type the number under the barcode').fill('0-547-92822-1')
  assert.equal(await one.locator('.type-isbn button').isDisabled(), true, 'a mistyped ISBN is not accepted')
  await one.getByLabel('Or type the number under the barcode').fill('978-0-547-92822-7')
  await one.locator('.type-isbn button').click()
  await one.locator('.added li.added', { hasText: 'The Hobbit' }).waitFor()
})

test('an unknown ISBN can be named by hand', async () => {
  await one.getByLabel('Or type the number under the barcode').fill('9780306406157')
  await one.locator('.type-isbn button').click()
  await one.getByRole('button', { name: 'Not known yet. Type its title' }).click()
  await one.getByLabel('Title', { exact: true }).fill('Grandma’s Recipe Cards')
  await one.getByRole('button', { name: 'Add to the shelf' }).click()
  await one.locator('.added li.added', { hasText: 'Recipe Cards' }).waitFor()
})

test('searching shows what is already on the shelf', async () => {
  await one.getByRole('button', { name: 'Search by name' }).click()
  await one.getByLabel('Title, author or ISBN').fill('hobbit')
  await one.locator('.results li', { hasText: 'The Hobbit' }).getByText('On your shelf').waitFor()
  await picture(one, 'search')
  // In a search box the first Escape clears the words, and the next one closes the panel.
  await one.keyboard.press('Escape')
  await one.keyboard.press('Escape')
  await spine(one, 'The Hobbit').waitFor()
  assert.equal(await one.locator('.spine').count(), 4)
})

test('a borrowed book remembers its library card', async () => {
  await one.getByRole('button', { name: 'Add', exact: true }).click()
  const home = one.getByLabel('We have it at home')
  assert.equal(await home.isChecked(), true)
  await one.getByRole('button', { name: 'Borrowed it? Add a library card' }).click()
  await one.getByLabel('Which library, or whose card').fill('Hill library')
  await one.keyboard.press('Escape')
  await one.getByRole('button', { name: 'Borrowed it? Add a library card' }).click()
  await one.getByLabel('Which library, or whose card').fill('Town library')
  await one.keyboard.press('Enter')
  const town = one.getByRole('button', { name: 'Town library' })
  await town.locator('.stamp').waitFor()
  assert.equal(await town.getAttribute('aria-pressed'), 'true')
  assert.match(await one.evaluate(() => document.activeElement.textContent), /Town library/, 'the new card has the focus')
  assert.equal(await home.isChecked(), false, 'a borrowed book goes back')
  await picture(one, 'library-card')
  await one.getByLabel('Title, author or ISBN').fill('hobbit')
  await one.getByRole('button', { name: 'Add it by hand' }).click()
  await one.getByLabel('Title', { exact: true }).fill('The Borrowed Atlas')
  await one.getByRole('button', { name: 'Add to the shelf' }).click()
  await one.locator('.added li.added', { hasText: 'The Borrowed Atlas' }).waitFor()
  // Back in its pocket, so the next books are your own again.
  await town.click()
  assert.deepEqual([await town.getAttribute('aria-pressed'), await home.isChecked()], ['false', true])
  await one.getByRole('button', { name: 'Close' }).click()

  await one.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'Town library' })
  await one.getByText('Showing 1 of 5.').waitFor()
  await spine(one, 'The Borrowed Atlas').hover()
  await one.locator('.peek', { hasText: 'Borrowed with Town library' }).waitFor()
  await spine(one, 'The Borrowed Atlas').click()
  await one.locator('.places').getByRole('button', { name: 'Town library', pressed: true }).waitFor()
  await one.keyboard.press('Escape')
  await one.getByRole('button', { name: 'Show every book' }).click()
})

test('library cards can be renamed, and taken away and put back', async () => {
  await one.getByRole('button', { name: 'Settings' }).click()
  await one.getByRole('button', { name: 'Change Town library' }).click()
  await one.getByLabel('Which library, or whose card').fill('Wren’s card')
  await one.getByRole('button', { name: 'moss' }).click()
  await one.getByRole('button', { name: 'Save', exact: true }).click()
  await one.getByRole('button', { name: 'Remove Wren’s card' }).click()
  await one.getByRole('button', { name: 'Remove Wren’s card' }).waitFor({ state: 'detached' })
  // Without closing Settings first.
  await one.getByRole('button', { name: 'Put it back' }).click()
  await one.getByRole('button', { name: 'Remove Wren’s card' }).waitFor()
  await one.keyboard.press('Escape')
  await spine(one, 'The Borrowed Atlas').click()
  const card = one.locator('.places').getByRole('button', { name: 'Wren’s card', pressed: true })
  await card.click()
  await one.locator('.places').getByRole('button', { name: 'Wren’s card', pressed: false }).waitFor()
  await one.getByRole('button', { name: 'Take off the shelf' }).click()
  await one.getByText('Taken off the shelf').waitFor()
  await saved(shelf, (text) => /"removedAt":\d.*Borrowed Atlas/.test(text) && text.includes('Wren’s card'))
})

test('the other reader joins on a phone', async () => {
  await one.getByRole('button', { name: 'Settings' }).click()
  await one.getByRole('button', { name: 'Copy invite link' }).click()
  await one.getByText('Invite link copied').waitFor()
  const link = await one.evaluate(() => navigator.clipboard.readText())
  await one.keyboard.press('Escape')
  await two.goto(shelf.origin)
  await two.getByLabel('Or paste the invite link').fill(link.slice(0, -5))
  await two.getByRole('button', { name: 'Open the door' }).click()
  await two.getByRole('alert').getByText('isn’t an invite').waitFor()
  await two.getByLabel('Or paste the invite link').fill(link)
  await two.getByRole('button', { name: 'Open the door' }).click()
  await two.getByRole('button', { name: 'Rowan' }).click()
  await spine(two, 'The Hobbit').waitFor()
})

test('marking a book as read shows a ribbon on both devices', async () => {
  await spine(two, 'The Hobbit').click()
  const page = two.locator('.reader-page', { hasText: 'Rowan' })
  assert.match(await two.locator('.reader-page').first().innerText(), /Rowan/, 'your own page comes first')
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page.getByLabel("Rowan's hearts").press('End')
  await page.getByText('Clear').waitFor()
  await page.getByLabel('Finished').fill('24 dec 2025')
  await page.getByLabel('Notes').fill('Second breakfast!')
  await page.getByLabel('Notes').blur()
  await saved(shelf, (text) => text.includes('Second breakfast!'))
  await picture(two, 'phone-book')
  await two.getByRole('button', { name: 'Close' }).click()
  await spine(two, 'The Hobbit').locator('.ribbon.cut-2.done').waitFor()
  await lookNow(one)
  await spine(one, 'The Hobbit').locator('.ribbon.cut-2.done').waitFor()
  await spine(one, 'The Hobbit').click()
  const seen = one.locator('.reader-page', { hasText: 'Rowan' })
  assert.equal(await seen.getByLabel('Finished').inputValue(), '24 December 2025')
  assert.equal(await seen.getByLabel('Notes').inputValue(), 'Second breakfast!')
  await one.keyboard.press('Escape')
})

test('quick changes on a slow connection are all kept', async () => {
  let n = 0
  one.context().slow = () => [900, 50, 600, 0, 300][n++ % 5]
  await spine(one, 'The Secret Garden').click()
  const page = one.locator('.reader-page', { hasText: 'Wren' })
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page.getByLabel("Wren's hearts").press('End')
  await page.getByLabel('Finished').fill('1 May 2025')
  await page.getByLabel('Notes').fill('The robin!')
  await page.getByLabel('Notes').blur()
  // A slip of the finger can be put right while the book is still open.
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await one.getByRole('button', { name: 'Put it back' }).click()
  await page.getByRole('button', { name: 'Read', exact: true, pressed: true }).waitFor()
  // Closing the page before it has finished saving is fine too.
  await one.reload()
  await saved(shelf, (text) => text.includes('The robin!'))
  one.context().slow = null
  await spine(one, 'The Secret Garden').click()
  assert.equal(await page.getByLabel('Finished').inputValue(), '1 May 2025')
  assert.equal(await page.getByLabel('Notes').inputValue(), 'The robin!')
  assert.equal(await page.getByLabel("Wren's hearts").getAttribute('aria-valuetext'), '5 out of 5 hearts')
  await one.keyboard.press('Escape')
})

test('details can be changed, and a book taken off and put back', async () => {
  await spine(one, 'Recipe Cards').click()
  await one.getByRole('button', { name: 'Edit details' }).click()
  await one.getByRole('textbox', { name: 'Author' }).fill('Grandma')
  await one.getByLabel('ISBN').fill('123')
  assert.equal(await one.getByRole('button', { name: 'Save changes' }).isDisabled(), true)
  await one.getByLabel('ISBN').fill('')
  await one.getByRole('button', { name: 'plum' }).click()
  await one.getByRole('button', { name: 'Save changes' }).click()
  await one.locator('.book-author', { hasText: 'Grandma' }).waitFor()
  await one.getByRole('button', { name: 'Take off the shelf' }).click()
  await spine(one, 'Recipe Cards').waitFor({ state: 'detached' })
  await one.getByRole('button', { name: 'Put it back' }).click()
  await spine(one, 'Recipe Cards').waitFor()
})

test('the shelf can be walked with the keyboard', async () => {
  await one.locator('.spine[tabindex="0"]').focus()
  const first = await focused()
  await one.keyboard.press('ArrowRight')
  const second = await focused()
  assert.notEqual(first, second)
  await one.locator('.peek').waitFor()
  await one.keyboard.press('Enter')
  await one.locator('dialog.book-panel').waitFor()
  await one.keyboard.press('Escape')
  await one.locator('dialog.book-panel').waitFor({ state: 'detached' })
  assert.equal(await focused(), second, 'focus goes back to the book')
})

test('ribbon buttons and search narrow the shelf', async () => {
  await one.getByRole('button', { name: /^Rowan/ }).click()
  await one.getByText('Showing 1 of 4.').waitFor()
  await one.getByRole('button', { name: 'Show every book' }).click()
  await one.getByLabel('Search the shelf').fill('zzz')
  await one.getByText('No books like that on this shelf.').waitFor()
  await one.getByLabel('Search the shelf').fill('tolkien')
  await one.getByText('Showing 1 of 4.').waitFor()
  await one.getByLabel('Search the shelf').fill('')
})

test('nothing went wrong behind the scenes', () => {
  assert.deepEqual(one.troubles, [])
  assert.deepEqual(two.troubles, [])
})
