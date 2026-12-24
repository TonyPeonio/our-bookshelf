// Runs the built site with a fresh, throwaway database, and opens it in Edge or Chrome.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const root = path.join(import.meta.dirname, '../..')
const wrangler = path.join(root, 'node_modules/wrangler/bin/wrangler.js')
/** Set this to a folder to keep screenshots. */
const PICTURES = process.env.SHELF_PICTURES

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })

export async function startShelf() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-test-'))
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: path.join(dir, 'logs') }
  const made = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir], { cwd: root, env, encoding: 'utf8' })
  if (made.status) throw new Error(made.stdout + made.stderr)
  const [port, inspector] = [await freePort(), await freePort()]
  const server = spawn(
    process.execPath,
    [wrangler, 'dev', '-c', 'dist/our_bookshelf/wrangler.json', '--persist-to', dir, '--port', String(port), '--inspector-port', String(inspector), '--show-interactive-dev-session=false'],
    { cwd: root, env },
  )
  let log = ''
  server.stdout.on('data', (d) => (log += d))
  server.stderr.on('data', (d) => (log += d))
  const origin = `http://localhost:${port}`
  for (let i = 0; ; i++) {
    const up = await fetch(origin + '/api/hello').then((r) => r.ok, () => false)
    if (up) break
    if (i > 150 || server.exitCode !== null) throw new Error('The site did not start.\n' + log)
    await new Promise((r) => setTimeout(r, 200))
  }
  return {
    origin,
    dir,
    log: () => log,
    stop: async () => {
      // Wrangler starts a helper of its own, so on Windows the whole family has to go.
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f'])
      else server.kill()
      for (let i = 0; i < 20; i++) {
        try {
          return fs.rmSync(dir, { recursive: true, force: true })
        } catch {
          await new Promise((r) => setTimeout(r, 200))
        }
      }
    },
  }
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

/** A tab that remembers anything that went wrong in it, and never calls book services for real. */
export async function openTab(context, known = {}) {
  const page = await context.newPage()
  page.troubles = []
  page.on('pageerror', (e) => page.troubles.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of (401|404|0)|ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(m.text())) page.troubles.push(m.text())
  })
  await page.route('**/api/lookup/isbn/*', (r) => {
    const book = known[r.request().url().split('/').at(-1)]
    return book ? r.fulfill({ json: { book } }) : r.fulfill({ status: 404, json: { error: 'Nobody knows that one.' } })
  })
  await page.route('**/api/lookup/search?*', (r) => r.fulfill({ json: { books: Object.values(known) } }))
  await page.route('**/api/books/*/details', (r) => r.fulfill({ json: { found: false } }))
  await page.route('**/api/covers*', (r) => r.fulfill({ status: 404 }))
  return page
}

export async function picture(page, name) {
  if (!PICTURES) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(PICTURES, name + '.png') })
}
