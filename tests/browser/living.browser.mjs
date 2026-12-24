// Offline, phones, settings, saving to Excel, and the installed app.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { after, before, test } from 'node:test'
import readExcel from 'read-excel-file/node'
import { fillShelf } from '../demo.mjs'
import { lookNow, openBrowser, openDevice, picture, saved, startShelf } from './helper.mjs'

let shelf, browser, page
before(async () => {
  shelf = await startShelf()
  fillShelf(shelf.books)
  browser = await openBrowser()
  page = await openDevice(browser, shelf, { me: 1, viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true })
  await page.goto(shelf.origin)
  await page.locator('.spine').first().waitFor()
})
after(async () => {
  await browser?.close()
  await shelf?.stop()
})

test('the site keeps its own rules about what may load', async () => {
  const rules = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  assert.match(rules, /default-src 'self'/)
  assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => 'allowed', () => 'stopped')), 'stopped')
  page.troubles.length = 0
})

test('no size of screen scrolls sideways or loses a book', async () => {
  for (const width of [320, 390, 600, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    const look = () => page.evaluate(() => {
      const width = document.querySelector('.inside').clientWidth
      const spines = [...document.querySelectorAll('.spine')]
      return {
        wide: document.documentElement.scrollWidth,
        books: spines.length,
        out: spines.filter((s) => parseFloat(s.style.left) < 0 || parseFloat(s.style.left) + parseFloat(s.style.width) > width).length,
      }
    })
    // Give the shelf a moment to pack itself again.
    let seen = await look()
    for (let i = 0; i < 30 && (seen.wide !== width || seen.out || seen.books !== 70); i++) {
      await page.waitForTimeout(100)
      seen = await look()
    }
    assert.equal(seen.wide, width, `sideways scrolling at ${width}`)
    assert.equal(seen.books, 70, `books at ${width}`)
    assert.equal(seen.out, 0, `books outside the shelf at ${width}`)
    if ([390, 768, 1920].includes(width)) await picture(page, `width-${width}`)
  }
  await page.setViewportSize({ width: 1280, height: 860 })
})

test('panels fit on a small phone', async () => {
  await page.setViewportSize({ width: 360, height: 640 })
  for (const [open, name] of [['Scan', 'scan'], ['Add', 'add'], ['Bring in', 'bring'], ['Settings', 'settings']]) {
    await page.getByRole('button', { name: open, exact: true }).click()
    await page.waitForTimeout(350)
    const box = await page.locator('dialog[open]').boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 360 && box.height <= 640, `${name} is ${JSON.stringify(box)}`)
    assert.equal(await page.locator('dialog[open] .panel-in').evaluate((el) => el.scrollWidth - el.clientWidth), 0, `${name} scrolls sideways`)
    await picture(page, `phone-${name}`)
    await page.keyboard.press('Escape')
  }
  await page.setViewportSize({ width: 1280, height: 860 })
})

test('every screen passes an accessibility check, day and evening', async () => {
  const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
  const check = async (light, width) => {
    // Only this tab may run the checker: the site's own rules would block it.
    const tab = await openDevice(browser, shelf, { me: 1, storage: { light }, viewport: { width, height: 860 }, bypassCSP: true })
    await tab.goto(shelf.origin)
    await tab.locator('.spine').first().waitFor()
    await tab.evaluate(axe)
    const problems = []
    const look = async (where) => {
      await tab.waitForTimeout(350)
      const { violations } = await tab.evaluate(() => globalThis.axe.run(document.querySelector('dialog[open]') ?? document, {
        resultTypes: ['violations'],
        // A spine says "Circe" and "Miller"; its spoken name is "Circe by Madeline Miller". Saying "Circe" still finds it.
        rules: { 'label-content-name-mismatch': { enabled: false } },
      }))
      problems.push(...violations.map((v) => `${light} ${where}: ${v.id} at ${v.nodes[0].target}`))
    }
    await look('shelf')
    await tab.locator('.spine').nth(1).click()
    await look('book')
    await tab.keyboard.press('Escape')
    for (const name of ['Scan', 'Add', 'Bring in', 'Settings']) {
      await tab.getByRole('button', { name, exact: true }).click()
      await look(name)
      if (name === 'Settings') {
        await tab.getByRole('button', { name: 'Lost a phone?' }).click()
        await look('new invite')
      }
      await tab.keyboard.press('Escape')
    }
    await tab.getByRole('button', { name: 'Settings' }).click()
    await tab.getByRole('button', { name: 'Sign this device out' }).click()
    await tab.getByText('Come on in').waitFor()
    await look('connect')
    await tab.context().close()
    return problems
  }
  assert.deepEqual((await Promise.all([check('day', 1280), check('evening', 390)])).flat(), [])
})

test('the invite lets a phone in from anywhere, until it is changed', async () => {
  const invite = async () => {
    await page.getByRole('button', { name: 'Copy invite link' }).click()
    await page.getByText('Link copied').last().waitFor()
    return page.evaluate(() => navigator.clipboard.readText())
  }
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.locator('.invite img').waitFor()
  await picture(page, 'settings')
  const link = await invite()
  const phone = await openDevice(browser, shelf, { outside: true, viewport: { width: 390, height: 844 } })
  await phone.goto(shelf.origin)
  await phone.getByText('Come on in').waitFor()
  await picture(phone, 'connect')
  await phone.getByRole('button', { name: 'try again' }).click()
  await phone.getByText('Come on in').waitFor()
  await phone.goto(link)
  await phone.getByText('Who’s this?').waitFor()
  assert.equal(new URL(phone.url()).hash, '', 'the invite does not stay in the address bar')
  await phone.getByRole('button', { name: 'Rowan' }).click()
  await phone.locator('.spine').first().waitFor()
  // Guests can pass the invite on, but not change it.
  await phone.getByRole('button', { name: 'Settings' }).click()
  await phone.getByRole('button', { name: 'Copy invite link' }).waitFor()
  assert.equal(await phone.getByRole('button', { name: 'Lost a phone?' }).count(), 0)
  await phone.keyboard.press('Escape')
  const tablet = await openDevice(browser, shelf, { outside: true, me: 2 })
  await tablet.goto(link)
  await tablet.locator('.spine').first().waitFor()

  await page.getByRole('button', { name: 'Lost a phone?' }).click()
  await picture(page, 'new-invite')
  await page.getByRole('button', { name: 'Make a new invite' }).click()
  await page.getByText('New invite made').waitFor()
  await phone.reload()
  await phone.getByText('The invite to this shelf has changed.').waitFor()
  assert.equal(await phone.locator('.spine').count(), 0)
  assert.equal(await phone.evaluate(() => localStorage.getItem('shelf-key')), null)

  // The new one works in that same tab, and on a device that still has the old one.
  const again = await invite()
  assert.notEqual(again, link)
  await phone.goto(again)
  await phone.getByText('Who’s this?').waitFor()
  await phone.context().close()
  await tablet.goto(again)
  await tablet.locator('.spine').first().waitFor()
  const kept = () => tablet.evaluate(() => localStorage.getItem('shelf-key'))
  for (let i = 0; i < 60 && (await kept()) !== shelf.key; i++) await tablet.waitForTimeout(50)
  assert.equal(await kept(), shelf.key)
  // An old one changes nothing.
  await tablet.goto(link)
  await tablet.locator('.spine').first().waitFor()
  await tablet.waitForTimeout(300)
  assert.equal(await kept(), shelf.key)
  await tablet.context().close()
  await page.keyboard.press('Escape')
})

test('when only your own devices can reach it, no invite is needed', async () => {
  shelf.everywhere = false
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByText('Nobody outside your network can open it.').waitFor()
  await picture(page, 'settings-own')
  await page.getByRole('button', { name: 'Copy the link' }).click()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), shelf.origin)
  await page.keyboard.press('Escape')
  shelf.everywhere = true
})

test('the shelf still opens while its computer is off', async () => {
  const tab = await openDevice(browser, shelf, { me: 1 })
  await tab.goto(shelf.origin)
  await tab.locator('.spine').first().waitFor()
  await tab.waitForFunction(async () => !!(await caches.match('saved-shelf')))
  tab.context().homeAsleep = true
  await tab.reload()
  await tab.getByText('The shelf’s computer can’t be reached just now.').waitFor()
  assert.equal(await tab.locator('.spine').count(), 70)
  tab.context().homeAsleep = false
  await lookNow(tab)
  await tab.getByText('The shelf’s computer can’t be reached').waitFor({ state: 'detached' })
  await tab.context().close()
})

test('everything can be saved as a spreadsheet', async () => {
  await page.getByRole('button', { name: 'Settings' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as Excel' }).click()])
  assert.match(download.suggestedFilename(), /^bookshelf-\d{4}-\d\d-\d\d\.xlsx$/)
  const [{ data: rows }] = await readExcel(await download.path())
  assert.equal(rows.length, 71)
  assert.deepEqual(rows[0].slice(0, 2), ['Title', 'Author'])
  assert.ok(rows[0].includes('Wren hearts'))
  await page.keyboard.press('Escape')
})

test('the scan shortcut opens the scanner', async () => {
  await page.goto(shelf.origin + '?do=scan')
  await page.getByRole('heading', { name: 'Add books' }).waitFor()
  assert.equal(new URL(page.url()).search, '')
  await page.keyboard.press('Escape')
})

test('the shelf opens without a connection, and says so', async () => {
  // One visit is enough: the page asks its helper to keep what it loaded.
  const tab = await openDevice(browser, shelf, { me: 1, viewport: { width: 1280, height: 860 } })
  const visitor = tab.context()
  await tab.goto(shelf.origin)
  await tab.locator('.spine').first().waitFor()
  await tab.waitForFunction(async () => (await (await caches.open('shelf-files-1')).keys()).filter((r) => r.url.includes('/art/')).length > 22)
  await visitor.goOffline(true)
  await tab.reload()
  await tab.locator('.spine').first().waitFor()
  await tab.getByText('You’re offline.').waitFor()
  assert.equal(await tab.locator('.spine').count(), 70)
  await tab.locator('.spine', { hasText: 'Circe' }).click()
  await tab.locator('.reader-page').first().getByRole('button', { name: 'Reading', exact: true }).click()
  await tab.keyboard.press('Escape')
  await picture(tab, 'offline')
  await tab.locator('.spine', { hasText: 'Circe' }).hover()
  await tab.locator('.peek .charm').first().waitFor()
  const missing = () => tab.evaluate(() => [...document.images].filter((i) => i.src.includes('/art/') && !i.naturalWidth).map((i) => i.src))
  assert.deepEqual(await missing(), [], 'all the little pictures are there')
  // Closing the page without a connection keeps the change for the next visit.
  await tab.reload()
  await tab.locator('.spine', { hasText: 'Circe' }).click()
  assert.equal(await tab.locator('.reader-page').first().getByRole('button', { name: 'Reading', exact: true }).getAttribute('aria-pressed'), 'true')
  await tab.keyboard.press('Escape')
  const readingNow = (text) => text.split('\n').filter((l) => l.includes('"status":"reading"')).length
  const before = readingNow(shelf.shelf)
  await visitor.goOffline(false)
  await lookNow(tab)
  await saved(shelf, (text) => readingNow(text) === before + 1, 'the change made offline')
  await tab.getByText('You’re offline.').waitFor({ state: 'detached' })
  assert.deepEqual(tab.troubles, [])
  await visitor.close()
})

test('signing out leaves nothing behind on the device', async () => {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign this device out' }).click()
  await page.getByText('Come on in').waitFor()
  assert.deepEqual(await page.evaluate(async () => [await caches.has('shelf-data'), Object.keys(localStorage).filter((k) => k.startsWith('shelf-'))]), [false, []])
})

test('nothing went wrong behind the scenes', () => assert.deepEqual(page.troubles, []))
