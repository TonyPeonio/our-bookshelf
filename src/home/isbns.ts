import { toIsbn13 } from '../../shared/isbn.ts'
import { ShelfIndex } from '../../shared/match.ts'
import type { Book } from '../../shared/types.ts'
import { firstAuthor, spellings } from './authors.ts'
import { savedIsbns, saveIsbns } from './drawer.ts'
import { getJson, OL } from './lookup.ts'

export interface NumberedDoc {
  title?: string
  author_name?: string[]
  isbn?: string[]
}
const AT_ONCE = 8
type Wanted = Pick<Book, 'id' | 'title' | 'authors'>

/** An English edition, if there is one. Self-published ones begin with 979-8. */
const best = (isbns: string[]) => {
  const good = isbns.map(toIsbn13).filter((n) => !!n) as string[]
  return good.find((n) => /^(978[01]|9798)/.test(n)) ?? good[0] ?? null
}

/** Finds an ISBN for each of these books among everything their authors wrote. */
export function matchIsbns(books: Wanted[], docs: NumberedDoc[]): Record<string, string> {
  const index = new ShelfIndex(books.map((b) => ({ ...b, isbn: null })))
  const out: Record<string, string> = {}
  for (const d of docs) {
    const isbn = best(d.isbn ?? [])
    if (!d.title || !isbn) continue
    for (const author of d.author_name ?? []) {
      const id = index.find({ title: d.title, authors: author })
      if (id) out[id] ??= isbn
    }
  }
  return out
}

const quoted = (s: string) => `"${s.replace(/["\\]/g, ' ').trim()}"`

/**
 * Any copy's ISBN will do to tell another site which book it is. It may not be the copy on the shelf, so it is only kept on this device.
 * Says how many books are left to look for. Whatever nobody answered is asked again the next time.
 */
export async function findIsbns(books: Wanted[], say: (left: number) => void): Promise<Record<string, string>> {
  const known = savedIsbns()
  const missing = () => books.filter((b) => firstAuthor(b.authors) && !(b.id in known))
  const authors = [...new Set(missing().map((b) => firstAuthor(b.authors)))]
  for (let i = 0; i < authors.length; i += AT_ONCE) {
    say(missing().length)
    const these = authors.slice(i, i + AT_ONCE)
    const q = `author:(${these.flatMap(spellings).map(quoted).join(' OR ')})`
    const found = await getJson<{ docs: NumberedDoc[] }>(`${OL}/search.json?q=${encodeURIComponent(q)}&limit=1000&fields=title,author_name,isbn`)
    if (found === undefined) break
    const mine = missing().filter((b) => these.includes(firstAuthor(b.authors)))
    const isbns = matchIsbns(mine, found?.docs ?? [])
    for (const b of mine) known[b.id] = isbns[b.id] ?? ''
    saveIsbns(known)
  }
  say(0)
  return known
}
