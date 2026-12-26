import type { Change } from './file.ts'
import type { Copy } from './keeper.ts'

/* What this device keeps for itself. Other sites on the same github.io address share the storage, so every name starts with "shelf-". */

const KEY = 'shelf-key'
const ME = 'shelf-me'
export const savedKey = () => localStorage.getItem(KEY)
export const saveKey = (key: string) => localStorage.setItem(KEY, key)
export const savedMe = () => {
  const n = Number(localStorage.getItem(ME))
  return n === 1 || n === 2 ? n : null
}
export const saveMe = (id: 1 | 2) => localStorage.setItem(ME, String(id))

/** Books whose series has been asked about, so it isn't asked again at every visit. After two months it's worth another try. */
const ASKED = 'shelf-asked'
/** Goes up when we get better at asking, so that everything is asked once more. */
const ASKED_HOW = 3
export function savedAsked(): Set<string> {
  try {
    const { v, since, books } = JSON.parse(localStorage.getItem(ASKED)!) as { v?: number; since: number; books: string[] }
    return new Set(v === ASKED_HOW && Date.now() - since < 60 * 86400000 ? books : [])
  } catch {
    return new Set()
  }
}
export function saveAsked(books: Set<string>) {
  try {
    const since = savedAsked().size ? (JSON.parse(localStorage.getItem(ASKED)!) as { since: number }).since : Date.now()
    localStorage.setItem(ASKED, JSON.stringify({ v: ASKED_HOW, since, books: [...books] }))
  } catch {
    // A full device only means asking again next time.
  }
}

/** An ISBN of some edition, for telling other sites which book it is. Empty when nobody knows one. */
const ISBNS = 'shelf-isbns'
export function savedIsbns(): Record<string, string> {
  try {
    return (JSON.parse(localStorage.getItem(ISBNS)!) as Record<string, string>) ?? {}
  } catch {
    return {}
  }
}
export function saveIsbns(isbns: Record<string, string>) {
  try {
    localStorage.setItem(ISBNS, JSON.stringify(isbns))
  } catch {
    // Then they are looked up again the next time.
  }
}

/* ---------- The newest copy of the shelf, to open without a connection ---------- */

const COPIES = 'shelf-data'
const COPY = 'saved-shelf'
const copies = async () => (typeof caches === 'undefined' ? null : caches.open(COPIES))

export async function savedCopy(): Promise<Copy | null> {
  try {
    const res = await (await copies())?.match(COPY)
    return res ? { text: await res.text(), sha: res.headers.get('x-sha') ?? '' } : null
  } catch {
    return null
  }
}
export const saveCopy = (c: Copy) =>
  copies()
    .then((store) => store?.put(COPY, new Response(c.text, { headers: { 'x-sha': c.sha } })))
    .catch(() => {})

/** Leaves nothing about the shelf behind on this device. */
export async function clearDrawer() {
  for (const name of [KEY, ME, ASKED, ISBNS, 'shelf-goodreads']) localStorage.removeItem(name)
  if (typeof caches === 'undefined') return
  await Promise.all([COPIES, 'shelf-covers-1'].map((name) => caches.delete(name))).catch(() => {})
}

/* ---------- Changes that still have to be saved ---------- */

const WAITING = 'shelf-waiting-'
const mine = WAITING + crypto.randomUUID()
// Held until this tab closes. Changes whose tab has gone are picked up by the next one.
void navigator.locks?.request(mine, () => new Promise(() => {}))

/** Says whether they are safe if this tab closes now. */
export function keepWaiting(changes: Change[]): boolean {
  try {
    if (changes.length) localStorage.setItem(mine, JSON.stringify(changes))
    else localStorage.removeItem(mine)
    return true
  } catch {
    localStorage.removeItem(mine)
    return changes.length === 0
  }
}

export async function leftBehind(): Promise<Change[]> {
  const open = new Set((await navigator.locks?.query())?.held?.map((l) => l.name))
  const found: Change[] = []
  for (const name of Object.keys(localStorage)) {
    if (!name.startsWith(WAITING) || name === mine || open.has(name)) continue
    try {
      found.push(...(JSON.parse(localStorage.getItem(name)!) as Change[]))
    } catch {
      // Not something we can read, so not something we can save.
    }
    localStorage.removeItem(name)
  }
  return found
}
