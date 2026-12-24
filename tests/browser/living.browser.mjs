// Offline, phones, settings, saving to Excel, and the installed app.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { after, before, test } from 'node:test'
import readExcel from 'read-excel-file/node'
import { fillShelf } from '../demo.mjs'
import { openBrowser, openTab, picture, startShelf } from './helper.mjs'

let shelf, browser, context, page, cookie
before(async () => {
  shelf = await startShelf()
  const [name, value] = (await fillShelf(shelf.origin)).split('=')
  cookie = { name, value, url: shelf.origin }
  browser = await openBrowser()
  context = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true })
  await context.addCookies([cookie])
  page = await openTab(context)
  page.setDefaultTimeout(5000)
  await page.goto(shelf.origin)
  await page.locator('.spine').first().waitFor()
})
after(async () => {
  await browser?.close()
  await shelf?.stop()
})

test('the site keeps its own rules about what may load', async () => {
  const res = await page.request.get(shelf.origin)
  assert.match(res.headers()['content-security-policy'] ?? '', /default-src 'self'/)
  assert.equal(res.headers()['x-content-type-options'], 'nosniff')
})

test('no size of screen scrolls sideways or loses a book', async () => {
  for (const width of [320, 390, 600, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    await page.waitForTimeout(250)
    const seen = await page.evaluate(() => {
      const width = document.querySelector('.inside').clientWidth
      const spines = [...document.querySelectorAll('.spine')]
      return {
        wide: document.documentElement.scrollWidth,
        books: spines.length,
        out: spines.filter((s) => parseFloat(s.style.left) < 0 || parseFloat(s.style.left) + parseFloat(s.style.width) > width).length,
      }
    })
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
    const visitor = await browser.newContext({ viewport: { width, height: 860 }, bypassCSP: true })
    await visitor.addCookies([cookie])
    const tab = await openTab(visitor)
    tab.setDefaultTimeout(8000)
    await tab.addInitScript((l) => localStorage.setItem('light', l), light)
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
      await tab.keyboard.press('Escape')
    }
    await visitor.close()
    return problems
  }
  assert.deepEqual((await Promise.all([check('day', 1280), check('evening', 390)])).flat(), [])
})

test('the invite link lets another phone in, until the key changes', async () => {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.locator('.invite img').waitFor()
  await picture(page, 'settings')
  await page.getByRole('button', { name: 'Copy invite link' }).click()
  await page.getByText('Invite link copied').waitFor()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  await page.keyboard.press('Escape')
  const phone = await openTab(await browser.newContext({ viewport: { width: 390, height: 844 } }))
  phone.setDefaultTimeout(5000)
  await phone.goto(link)
  await phone.getByText('Who’s this?').waitFor()
  assert.equal(new URL(phone.url()).hash, '', 'the key does not stay in the address bar')
  await phone.getByRole('button', { name: 'Rowan' }).click()
  await phone.locator('.spine').first().waitFor()

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Make a new key' }).click()
  await page.getByRole('button', { name: 'Yes, sign other devices out' }).click()
  await page.getByText('New key made').waitFor()
  await phone.reload()
  await phone.getByText('Come on in').waitFor()
  await phone.context().close()
  await page.keyboard.press('Escape')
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
  await page.goto(shelf.origin + '/?do=scan')
  await page.getByRole('heading', { name: 'Add books' }).waitFor()
  assert.equal(new URL(page.url()).search, '')
  await page.keyboard.press('Escape')
})

test('the shelf opens without a connection, and says so', async () => {
  // One visit is enough: the page asks its helper to keep what it loaded.
  const visitor = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  await visitor.addCookies([cookie])
  const tab = await openTab(visitor)
  tab.setDefaultTimeout(5000)
  await tab.goto(shelf.origin)
  await tab.locator('.spine').first().waitFor()
  await tab.waitForFunction(async () => (await (await caches.open('shelf-files-1')).keys()).length > 10)
  await visitor.setOffline(true)
  await tab.reload()
  await tab.locator('.spine').first().waitFor()
  await tab.getByText('You’re offline.').waitFor()
  assert.equal(await tab.locator('.spine').count(), 70)
  await tab.locator('.spine', { hasText: 'Circe' }).click()
  await tab.locator('.reader-page').first().getByRole('button', { name: 'Reading', exact: true }).click()
  await tab.getByText("You're offline. You can look at the shelf").waitFor()
  await picture(tab, 'offline')
  await visitor.setOffline(false)
  await tab.evaluate(() => dispatchEvent(new Event('online')))
  await tab.getByText('You’re offline.').waitFor({ state: 'detached' })
  assert.deepEqual(tab.troubles, [])
  await visitor.close()
})

test('signing out leaves nothing behind on the device', async () => {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign this device out' }).click()
  await page.getByText('Come on in').waitFor()
  assert.equal(await page.evaluate(async () => !!(await (await caches.open('shelf-data')).match('/saved-library'))), false)
})

test('nothing went wrong behind the scenes', () => assert.deepEqual(page.troubles, []))
