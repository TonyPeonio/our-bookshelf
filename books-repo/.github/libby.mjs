// Fetches the Libby timeline the shelf asked for. Libby's server only answers other servers, not other sites' pages.
import fs from 'node:fs'

const { id, url: raw } = JSON.parse(fs.readFileSync('libby/ask.json', 'utf8'))

async function timeline() {
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.hostname !== 'share.libbyapp.com') throw new Error('A Libby timeline link starts with https://share.libbyapp.com')
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { accept: 'application/json, text/csv' } }).catch(() => null)
  if (!res?.ok) throw new Error('Libby didn’t answer for that link. Export the timeline again and paste the new link.')
  if (!/(^|\.)libbyapp\.com$/.test(new URL(res.url).hostname)) throw new Error('That link led somewhere else.')
  const text = await res.text()
  if (text.length > 8_000_000) throw new Error('That timeline is too big to read in one go.')
  return text
}

const answer = await timeline().then((text) => ({ id, text }), (e) => ({ id, problem: e.message }))
fs.writeFileSync('libby/answer.json', JSON.stringify(answer) + '\n')
console.log(answer.problem ?? 'Got it.')
