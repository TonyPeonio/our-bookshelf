// Counting how often a book was read, and adding a whole series at once.
import assert from 'node:assert/strict'
import { after, afterEach, before, test } from 'node:test'
import { fillShelf } from '../demo.mjs'
import { fair, openBrowser, openDevice, picture, saved, startShelf } from './helper.mjs'

const known = {
  9780306406157: { title: 'Tidewater', authors: 'Ada Finch', pages: 300 },
  9780142410349: { title: 'Pebble', authors: 'Bo Marsh', pages: 210 },
}
const series = [
  {
    name: 'The Lantern Road', author: 'Ada Finch', others: ['Quillfeather'],
    books: [['1', 'Tidewater', 2010], ['2', 'Hollow Hill', 2012], ['2.5', 'The Ferryman', 2013], ['3', 'Nightjar', 2015], ['4', 'Snowmelt'], ['5', 'Saltmarsh', 2999]],
  },
  // Nobody knows that these belong together.
  { name: '', author: 'Bo Marsh', wiki: false, books: [], others: ['Pebble', 'Shingle', 'Driftwood'] },
]
let shelf, browser, page
before(async () => {
  shelf = await startShelf()
  fillShelf(shelf)
  browser = await openBrowser()
  page = await openDevice(browser, shelf, { me: 1, known, series, viewport: { width: 1280, height: 900 } })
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
const spine = (title, p = page) => p.locator('.spine', { hasText: title })
const count = async () => Number((await page.locator('.count').innerText()).match(/\d+/)[0])
const type = async (isbn, p = page) => {
  await p.getByLabel('Or type the number under the barcode').fill(isbn)
  await p.locator('.type-isbn button').click()
}

test('a book says how often it was read, and the count can be changed', async () => {
  await spine('Emma').click()
  const mine = page.locator('.reader-page', { hasText: 'Wren' })
  await mine.getByRole('button', { name: 'Read', exact: true }).waitFor()
  await mine.getByText('Read once', { exact: true }).waitFor()
  assert.equal(await mine.getByRole('button', { name: 'Once less' }).isDisabled(), true)
  await mine.getByRole('button', { name: 'Once more' }).click()
  await mine.getByText('Read twice', { exact: true }).waitFor()
  await mine.getByRole('button', { name: 'Once more' }).click()
  await mine.getByText('Read 3 times', { exact: true }).waitFor()
  await saved(shelf, (text) => text.includes('"times":3'))
  await picture(page, 'times')
  await fair(page, 'a book read three times')
})

test('reading it again adds one, and a slip of the finger doesn’t', async () => {
  await spine('Emma').click()
  const mine = page.locator('.reader-page', { hasText: 'Wren' })
  await mine.getByRole('button', { name: 'Reading' }).click()
  await mine.getByText('Read 3 times before').waitFor()
  // The ribbon stays: it was read before.
  await spine('Emma').locator('.ribbon.cut-1.done').waitFor()
  await mine.getByRole('button', { name: 'Read', exact: true }).click()
  await mine.getByText('Read 3 times', { exact: true }).waitFor()
  await mine.getByRole('button', { name: 'Reading' }).click()
  await page.keyboard.press('Escape')
  await spine('Emma').click()
  await mine.getByRole('button', { name: 'Read', exact: true }).click()
  await mine.getByText('Read 4 times', { exact: true }).waitFor()
  assert.match(await mine.getByLabel('Finished').inputValue(), new RegExp(String(new Date().getFullYear())), 'it was finished today')
})

test('the shelf can be arranged by how often you’ve read each book', async () => {
  await page.getByLabel('Arrange').selectOption('times')
  const tags = page.locator('.tag, .shelf-tag, [class*=tag]')
  await tags.filter({ hasText: 'Read 4 times' }).first().waitFor()
  assert.match(await page.locator('.spine').first().getAttribute('aria-label'), /^Emma/)
  await picture(page, 'by-times')
  await page.getByLabel('Arrange').selectOption('newest')
})

test('one scanned book brings the rest of its series', async () => {
  const before = await count()
  await page.getByRole('button', { name: 'Scan', exact: true }).click()
  await page.getByLabel('We have it at home').uncheck()
  await type('9780306406157')
  await page.getByRole('button', { name: 'Whole series of Tidewater' }).click()
  const panel = page.locator('.series-panel')
  await panel.getByRole('heading', { name: 'The Lantern Road' }).waitFor()
  const ticks = async () => Promise.all((await panel.locator('.series-list').first().locator('li').all()).map(async (li) => `${(await li.locator('input').isChecked()) ? '+' : '-'} ${(await li.innerText()).replace(/\s+/g, ' ')}`))
  assert.deepEqual(await ticks(), ['+ 1 Tidewater On your shelf', '+ 2 Hollow Hill 2012', '- 2.5 The Ferryman 2013, extra', '+ 3 Nightjar 2015', '- 4 Snowmelt No date yet', '- 5 Saltmarsh Out in 2999'])
  await panel.getByRole('button', { name: 'Add 2 books, mark 1 as read' }).waitFor()
  await picture(page, 'series')
  await fair(page, 'the series')
  await panel.getByRole('button', { name: 'Is one missing?' }).click()
  await panel.getByLabel('Quillfeather').waitFor()
  await panel.getByLabel('The Ferryman').check()
  await panel.getByRole('button', { name: 'Add 3 books, mark 1 as read' }).click()
  await page.getByText('3 books joined the shelf').waitFor()
  assert.equal(await count(), before + 4)
  await page.getByRole('button', { name: 'Close' }).last().click()
  for (const title of ['Tidewater', 'Hollow Hill', 'The Ferryman', 'Nightjar']) await spine(title).locator('.ribbon.cut-1.done').waitFor()
  await saved(shelf, (text) => text.split('"series":"The Lantern Road"').length === 5)

  await page.getByRole('button', { name: 'Undo' }).click()
  await spine('Nightjar').waitFor({ state: 'detached' })
  assert.equal(await count(), before + 1)
  assert.equal(await spine('Tidewater').locator('.ribbon').count(), 0, 'Tidewater is as it was')
})

test('it can be for the other reader, for both, or for a book at home', async () => {
  await spine('Tidewater').click()
  await page.getByRole('button', { name: 'Add the whole series' }).click()
  const panel = page.locator('.series-panel')
  await panel.getByLabel('Rowan has read them').check()
  await panel.getByLabel('We have them at home').check()
  await panel.getByRole('button', { name: 'Choose none' }).click()
  assert.equal(await panel.getByRole('button', { name: 'None chosen' }).isDisabled(), true)
  await panel.getByRole('button', { name: 'Choose all' }).click()
  await panel.getByLabel('Saltmarsh').uncheck()
  await panel.getByRole('button', { name: 'Add 4 books, mark 1 as read' }).click()
  await page.getByText('4 books joined the shelf').waitFor()
  await page.keyboard.press('Escape')
  await spine('Snowmelt').locator('.ribbon.cut-2.done').waitFor()
  await spine('Snowmelt').locator('.ribbon.cut-1.done').waitFor()
  await spine('Snowmelt').click()
  assert.equal(await page.getByLabel('There’s a copy at home').isChecked(), true)
  // Now only the one that isn't out yet is left.
  await page.getByRole('button', { name: 'Add the whole series' }).click()
  await panel.locator('.have', { hasText: 'Nightjar' }).getByText('Read').waitFor()
  assert.equal(await panel.locator('.series-list input').count(), 1)
})

test('a book you took off isn’t added again with the rest', async () => {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await spine('Hollow Hill').click()
  await page.getByRole('button', { name: 'Take off the shelf' }).click()
  await spine('Hollow Hill').waitFor({ state: 'detached' })
  await spine('Tidewater').click()
  await page.getByRole('button', { name: 'Add the whole series' }).click()
  const row = page.locator('.series-panel li', { hasText: 'Hollow Hill' })
  await row.getByText('You took it off').waitFor()
  assert.equal(await row.locator('input').isChecked(), false)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Put it back' }).click()
  await spine('Hollow Hill').waitFor()
})

test('when nobody knows the series, its author’s other books are there to pick from', async () => {
  await page.getByRole('button', { name: 'Scan', exact: true }).click()
  await type('9780142410349')
  await page.getByRole('button', { name: 'Whole series of Pebble' }).click()
  const panel = page.locator('.series-panel')
  await panel.getByText('Nobody has written down which series this is.').waitFor()
  await panel.getByLabel('Name of the series').fill('The Beach Books')
  await panel.getByLabel('Shingle').check()
  await picture(page, 'series-unknown')
  await fair(page, 'an unknown series')
  await panel.getByRole('button', { name: 'Add 1 book' }).click()
  await saved(shelf, (text) => text.split('"series":"The Beach Books"').length === 3)
})

test('a shelf full of long titles is put in order by itself', async () => {
  const other = await startShelf()
  try {
    const add = (id, title, authors = 'Mira Vale') => ({ do: 'add', id, at: 1, by: 1, book: { title, authors, pages: 300, coverUrl: null }, home: true, readBy: [1] })
    fillShelf(other, [
      add('a', 'Moss Kingdom Book 1'), add('b', 'Fernlight: Moss Kingdom, Book Two'), add('c', 'Moss Kingdom #3: Barkskin'), add('d', 'Rootbound (Book 4 of the Moss Kingdom)'), add('e', 'A Day Alone'),
      add('f', 'Brine', 'Jory Penn'), add('g', 'Kelp', 'Jory Penn'), add('h', 'Old Tale', 'Jory Penn'),
    ])
    const editions = {
      Brine: { author: 'Jory Penn', entries: [{ title: 'Brine', series: ['Tidepool Tales, 1'] }, { title: 'Brine', series: ['Tidepool Tales'] }] },
      Kelp: { author: 'Jory Penn', entries: [{ title: 'Kelp: Tidepool Tales Book 2' }] },
      'Old Tale': { author: 'Jory Penn', entries: [{ title: 'Old Tale', series: ['Penguin Classics'] }] },
    }
    const p = await openDevice(browser, other, { me: 1, editions, viewport: { width: 1100, height: 860 } })
    // Opened in a tab that nobody looks at yet.
    await p.addInitScript(() => Object.defineProperty(document, 'visibilityState', { get: () => (sessionStorage.getItem('looking') ? 'visible' : 'hidden') }))
    await p.goto(other.origin)
    const says = (label) => p.locator(`.spine[aria-label*="${label}"]`).waitFor()
    for (const no of [1, 2, 3, 4]) await says(`Book ${no} of Moss Kingdom`)
    await p.waitForTimeout(1500)
    assert.equal(await p.locator('.spine[aria-label*="Tidepool"]').count(), 0, 'nobody is asked meanwhile')
    // Coming back to it is enough to go on.
    await p.evaluate(() => {
      sessionStorage.setItem('looking', '1')
      document.dispatchEvent(new Event('visibilitychange'))
    })
    for (const no of [1, 2]) await says(`Book ${no} of Tidepool Tales`)
    await picture(p, 'series-by-title')
    const label = (title) => p.locator('.spine', { hasText: title }).getAttribute('aria-label')
    for (const title of ['A Day Alone', 'Old Tale']) assert.doesNotMatch(await label(title), /(Book|Part) .*of/)

    // Taken out by hand, it stays out.
    await p.locator('.spine[aria-label*="Book 3 of Moss"]').click()
    await p.getByRole('button', { name: 'Edit details' }).click()
    await p.getByLabel('Series', { exact: true }).fill('')
    await p.getByLabel('Number', { exact: true }).fill('')
    await p.getByRole('button', { name: 'Save changes' }).click()
    await p.keyboard.press('Escape')
    await p.waitForTimeout(1500)
    await p.reload()
    await says('Book 4 of Moss Kingdom')
    await p.waitForTimeout(1500)
    assert.doesNotMatch(await label('Barkskin'), /Moss Kingdom\. /)
    assert.deepEqual(p.troubles, [])
    await p.context().close()
  } finally {
    await other.stop()
  }
})

test('it fits on a phone, and says when nobody answers', async () => {
  const phone = await openDevice(browser, shelf, { me: 2, known, series, storage: { light: 'evening' }, viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await phone.goto(shelf.origin)
  await spine('Nightjar', phone).click()
  await picture(phone, 'phone-times')
  phone.context().offline = true
  await phone.getByRole('button', { name: 'Add the whole series' }).click()
  const panel = phone.locator('.series-panel')
  await panel.getByText('didn’t answer').waitFor()
  phone.context().offline = false
  await panel.getByRole('button', { name: 'Try again' }).click()
  await panel.getByRole('heading', { name: 'The Lantern Road' }).waitFor()
  await picture(phone, 'phone-series')
  const box = await panel.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 360 && box.height <= 740, JSON.stringify(box))
  assert.equal(await panel.locator('.panel-in').evaluate((el) => el.scrollWidth - el.clientWidth), 0, 'it scrolls sideways')
  await fair(phone, 'the series on a phone')
  assert.deepEqual(phone.troubles, [])
  await phone.context().close()
})

test('books that don’t say which series they are in line up by themselves', async () => {
  const other = await startShelf()
  try {
    const add = (title, authors, n) => ({ do: 'add', id: 'b' + n, at: n, by: 1, book: { title, authors }, home: false, readBy: [] })
    const names = [['Nightjar', 'Ada Finch'], ['Pebble', 'Bo Marsh'], ['Tidewater', 'Ada Finch'], ['Shingle', 'Bo Marsh'], ['Hollow Hill', 'Ada Finch'], ['Zinnia', 'Cleo Ash']]
    fillShelf(other, names.map(([t, a], n) => add(t, a, n + 1)))
    const tab = await openDevice(browser, other, { me: 1, known, series, viewport: { width: 1280, height: 900 } })
    const order = () => tab.locator('.spine').evaluateAll((all) => all.map((s) => s.getAttribute('aria-label').split(/ by |,|\./)[0]))
    await tab.goto(other.origin)
    await tab.waitForFunction(() => document.querySelectorAll('.spine')[1]?.getAttribute('aria-label').startsWith('Tidewater'))
    assert.deepEqual(await order(), ['Zinnia', 'Tidewater', 'Hollow Hill', 'Nightjar', 'Pebble', 'Shingle'])
    await picture(tab, 'together')
    assert.equal(tab.context().askedSeries.length, 1, 'all of them in one go')

    // They are a matched set: one colour, one height, and numbers from first to last.
    const looks = () => tab.locator('.spine.in-set').evaluateAll((all) => all.map((s) => [s.querySelector('.spine-no').textContent, s.style.getPropertyValue('--cloth'), s.style.height, s.style.fontFamily]))
    const before = await looks()
    assert.deepEqual(before.map(([no]) => no), ['1', '2', '3'])
    assert.equal(new Set(before.map((l) => l.slice(1).join())).size, 1, JSON.stringify(before))
    assert.equal(await tab.locator('.spine:not(.in-set)').count(), 3)
    assert.match(await tab.locator('.spine', { hasText: 'Nightjar' }).getAttribute('aria-label'), /Book 3 of The Lantern Road\./)
    await tab.locator('.spine', { hasText: 'Hollow Hill' }).click()
    await tab.getByRole('button', { name: 'Edit details' }).click()
    await tab.getByText('Spine colour of all 3 books in the series').waitFor()
    await tab.getByRole('button', { name: 'rose', exact: true }).click()
    await tab.waitForFunction(() => [...document.querySelectorAll('.spine.in-set')].every((s) => s.style.getPropertyValue('--cloth') === '#c18188'))
    await picture(tab, 'set-colour')
    await fair(tab, 'the colours of a set')

    // Its spine is as thick as it is long.
    for (const [pages, width] of [['600', '51px'], ['1200', '102px']]) {
      if (pages !== '600') await tab.getByRole('button', { name: 'Edit details' }).click()
      await tab.getByLabel('Pages').fill(pages)
      await tab.getByRole('button', { name: 'Save changes' }).click()
      await tab.waitForFunction((w) => [...document.querySelectorAll('.spine')].find((s) => s.textContent.includes('Hollow Hill')).style.width === w, width)
    }
    await tab.keyboard.press('Escape')
    await tab.locator('dialog[open]').waitFor({ state: 'detached' })

    // Taking a series out sticks, and nobody is asked about the same books again.
    await tab.locator('.spine', { hasText: 'Nightjar' }).click()
    await tab.getByRole('button', { name: 'Edit details' }).click()
    await tab.getByLabel('Series', { exact: true }).fill('')
    await tab.getByLabel('Number', { exact: true }).fill('')
    await tab.getByRole('button', { name: 'Save changes' }).click()
    await saved(other, (text) => text.split('"series":"The Lantern Road"').length === 3, 'one less')
    await tab.reload()
    await tab.locator('.spine').first().waitFor()
    await tab.waitForTimeout(1500)
    assert.equal(tab.context().askedSeries.length, 1, 'it asked again')
    assert.equal(other.shelf.split('"series":"The Lantern Road"').length, 3)
    assert.deepEqual(tab.troubles, [])
    await tab.context().close()
  } finally {
    await other.stop()
  }
})

test('nothing went wrong behind the scenes', () => assert.deepEqual(page.troubles, []))
