import type { Files } from './keeper.ts'

export const ASK = 'libby/ask.json'
export const ANSWER = 'libby/answer.json'

const LINK = 'A Libby timeline link starts with https://share.libbyapp.com'

/**
 * Libby's server doesn't let other sites' pages read a timeline, so a small GitHub job fetches it instead:
 * we leave the link in the books' repository, the job wakes up, and leaves the timeline next to it.
 */
export async function fetchTimeline(files: Files, raw: string, every = 3000): Promise<string> {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error(LINK)
  }
  if (url.protocol !== 'https:' || url.hostname !== 'share.libbyapp.com') throw new Error(LINK)

  const id = crypto.randomUUID()
  for (let tries = 0; ; tries++) {
    const old = await files.read(ASK)
    const saved = await files.write(ASK, JSON.stringify({ id, url: url.href }) + '\n', old && old !== 'same' ? old.sha : null, 'Ask for the Libby timeline')
    if (saved !== 'moved') break
    if (tries > 5) throw new Error('GitHub is busy just now. Try again in a moment.')
  }
  let etag: string | null = null
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, every))
    const got = await files.read(ANSWER, etag)
    if (!got || got === 'same') continue
    etag = got.etag
    const answer = JSON.parse(got.text) as { id: string; text?: string; problem?: string }
    if (answer.id !== id) continue
    if (answer.text) return answer.text
    throw new Error(answer.problem ?? 'Libby didn’t answer for that link.')
  }
  throw new Error('That’s taking longer than usual. In Libby, choose Spreadsheet instead and drop the file below.')
}
