// Looks after the small program that saves the books, on your Cloudflare account.
//   npm run deploy-books   puts it online, and tells the site where it is
//   npm run new-invite     makes a new invite when everyone has lost theirs
import { execSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const root = path.join(import.meta.dirname, '..')
const config = path.join(root, 'shelf.config.json')
const SITE = 'https://tonypeonio.github.io/our-bookshelf/'
const env = { ...process.env, WRANGLER_HIDE_BANNER: 'true' }
const wrangler = (args, input) => execSync(`npx --yes wrangler@4 ${args}`, { cwd: root, env, input, encoding: 'utf8', stdio: [input === undefined ? 'inherit' : 'pipe', 'pipe', 'inherit'] })

if (process.argv[2] === 'deploy') {
  const said = wrangler('deploy')
  console.log(said)
  const address = said.match(/https:\/\/our-bookshelf\.[\w-]+\.workers\.dev/)?.[0]
  if (!address) throw new Error('It’s online, but I couldn’t find its address above. Put it in shelf.config.json.')
  fs.writeFileSync(config, JSON.stringify({ books: address }, null, 2) + '\n')
  console.log(`The books are saved at ${address}. Commit shelf.config.json and push, so the site knows.`)
} else if (process.argv[2] === 'new-invite') {
  const { books } = JSON.parse(fs.readFileSync(config, 'utf8'))
  const pass = randomBytes(32).toString('hex')
  // Only the owner of the Cloudflare account can do this. The pass works for a few seconds and is then removed.
  wrangler('secret put RESCUE', pass)
  try {
    let res
    for (let i = 0; i < 15; i++) {
      res = await fetch(`${books}/api/door`, { method: 'POST', headers: { authorization: `Bearer ${pass}` } })
      if (res.ok) break
      await new Promise((r) => setTimeout(r, 1000))
    }
    if (!res.ok) throw new Error(`The shelf answered with a ${res.status}.`)
    const { key } = await res.json()
    console.log(`The new invite, for both of you:\n${SITE}#key=${key}`)
  } finally {
    wrangler('secret delete RESCUE', 'y\n')
  }
} else console.log('Use npm run deploy-books or npm run new-invite.')
