import { countryName } from '../../shared/countries.ts'
import { groupBy, mostCommon } from '../../shared/lists.ts'
import { hash } from '../../shared/match.ts'
import { hasRead, sayTimes, timesRead, type ReaderId } from '../../shared/types.ts'
import type { BookView } from '../store.ts'
import { TYPICAL } from './length.ts'
import { clothFor, clothOrder } from './palette.ts'
import { byAuthor, inOrder, newestTogether, places, sortTitle } from './together.ts'

export const ARRANGE = {
  newest: 'Newest first',
  author: 'By author',
  title: 'By title',
  colour: 'By colour',
  genre: 'By genre',
  series: 'By series',
  finished: 'By when we read it',
  times: 'By times I’ve read it',
} as const
export type Arrange = keyof typeof ARRANGE

export const SHOW = {
  all: 'Every book',
  want: 'Want to read',
  unread: 'Not read by either of us',
  home: 'At home',
  libby: 'From Libby',
  ku: 'Kindle Unlimited',
  kindle: 'On Kindle',
} as const
/** One of those, or the books borrowed with one library card. */
export type Show = keyof typeof SHOW | `card:${string}`

export interface Filter {
  text: string
  who: ReaderId[]
  show: Show
}

const fold = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function filterBooks(books: BookView[], f: Filter): BookView[] {
  const words = fold(f.text).split(/\s+/).filter(Boolean)
  return books.filter((b) => {
    if (words.length) {
      const text = fold(`${b.title} ${b.authors} ${b.series ?? ''} ${b.genre ?? ''} ${b.country ? countryName(b.country) : ''} ${b.isbn ?? ''}`)
      if (!words.every((w) => text.includes(w))) return false
    }
    if (!f.who.every((r) => hasRead(b.by[r]))) return false
    switch (f.show) {
      case 'all':
        return true
      case 'want':
        return b.by[1]?.status === 'want' || b.by[2]?.status === 'want'
      case 'unread':
        return !readByAny(b)
      default:
        return f.show.startsWith('card:') ? b.lent.some((c) => 'card:' + c.id === f.show) : b.sources.some((s) => s.kind === f.show)
    }
  })
}

const letter = (s: string) => (/^[a-z]/.test(s) ? s[0].toUpperCase() : '#')
const lastRead = (b: BookView) => [b.by[1], b.by[2]].map((r) => (hasRead(r) ? (r!.finishedOn ?? '') : '')).sort().at(-1)!
const readByAny = (b: BookView) => hasRead(b.by[1]) || hasRead(b.by[2])

export interface Group {
  label: string | null
  books: BookView[]
}

/**
 * Authors and series stay together, except where the point is something else: the alphabet, or the days you finished them.
 * `me` is whoever is looking, for the arrangement that counts how often they've read each book.
 */
export function arrangeBooks(books: BookView[], how: Arrange, me: ReaderId | null = null): Group[] {
  const group = (sorted: BookView[], label: (b: BookView) => string) => [...groupBy(sorted, label)].map(([l, some]) => ({ label: l, books: some }))
  const at = places(books)
  const authors = byAuthor(at)
  const list = [...books].sort(authors)
  switch (how) {
    case 'newest':
      return [{ label: null, books: newestTogether(books) }]
    case 'author':
      return group(list, (b) => (at.get(b.id)!.author ? letter(at.get(b.id)!.filed) : 'Unknown'))
    case 'title':
      return group(list.sort((a, b) => inOrder(sortTitle(a.title), sortTitle(b.title))), (b) => letter(sortTitle(b.title)))
    case 'colour':
      return [{ label: null, books: list.sort((a, b) => clothOrder(clothFor(a)) - clothOrder(clothFor(b))) }]
    case 'genre': {
      // Not everyone gives every book of a series the same genre. It goes where most of it belongs.
      const of = new Map([...groupBy(list, (b) => at.get(b.id)!.series)].map(([s, some]) => [s, s && mostCommon(some.flatMap((b) => b.genre ?? []))]))
      const groups = group(list, (b) => of.get(at.get(b.id)!.series) || b.genre || 'Everything else')
      return groups.sort((a, b) => Number(a.label === 'Everything else') - Number(b.label === 'Everything else') || a.label!.localeCompare(b.label!))
    }
    case 'series': {
      const [some, none] = [list.filter((b) => b.series), list.filter((b) => !b.series)]
      // By the alphabet, except that an author's other series come along with their first.
      const all = [...groupBy(some, (b) => at.get(b.id)!.series).values()]
      const first = new Map([...groupBy(some, (b) => at.get(b.id)!.author)].map(([who, own]) => [who, at.get(own[0].id)!.series]))
      const who = (own: BookView[]) => at.get(own[0].id)!.author
      return [
        ...all.sort((a, b) => inOrder(first.get(who(a))!, first.get(who(b))!)).map((own) => ({ label: mostCommon(own.map((b) => b.series!))!, books: own })),
        ...(none.length ? [{ label: 'On their own', books: none }] : []),
      ]
    }
    case 'finished': {
      const [read, not] = [list.filter(readByAny), list.filter((b) => !readByAny(b))]
      read.sort((a, b) => lastRead(b).localeCompare(lastRead(a)))
      return [
        ...group(read, (b) => lastRead(b).slice(0, 4) || 'Some time ago'),
        ...(not.length ? [{ label: 'Still to come', books: not }] : []),
      ]
    }
    case 'times': {
      const mine = (b: BookView) => timesRead(b.by[me ?? 1])
      return group(list.sort((a, b) => mine(b) - mine(a)), (b) => (mine(b) ? `Read ${sayTimes(mine(b))}` : 'Not read yet'))
    }
  }
}

/* ---------- Packing books onto shelves ---------- */

export interface Placed {
  book: BookView
  x: number
  w: number
  h: number
  lean: boolean
}
export interface Shelf {
  books: Placed[]
  tags: { text: string; x: number }[]
  ornament: { name: OrnamentName; x: number } | null
}

/** Shown at twice the size they were drawn. */
export const ORNAMENTS = {
  garden: [36, 46],
  hen: [28, 28],
  mushrooms: [26, 26],
  crystal: [28, 30],
  mug: [24, 22],
} as const
export type OrnamentName = keyof typeof ORNAMENTS
const ORNAMENT_NAMES = Object.keys(ORNAMENTS) as OrnamentName[]

/** A book twice as long is twice as thick. Only the shortest are a little thicker than that, or nobody could read or tap them. */
const PER_PAGE = 0.085
const [THIN, THICK] = [17, 130]

export function spineSize(b: BookView, shelfHeight: number): { w: number; h: number } {
  const n = hash(b.id)
  const scale = shelfHeight / 190
  return {
    w: Math.round(Math.max(THIN, Math.min(THICK, (b.long ?? b.pages ?? TYPICAL) * PER_PAGE)) * (0.55 + 0.45 * scale)),
    // The books of a set are all as tall as each other.
    h: Math.round(shelfHeight * (0.74 + (((b.set?.look ?? n) >>> 5) % 19) / 100)),
  }
}

const TAG_WIDTH = (text: string) => 18 + text.length * 7.4
const EDGE = 10
/** A little air on either side of a set. */
const APART = 6

export function packShelves(groups: Group[], width: number, shelfHeight: number, atLeast: number): Shelf[] {
  const shelves: Shelf[] = []
  let shelf: Shelf
  let x = 0
  let tagEnd = 0
  let room = width - EDGE

  const open = () => {
    shelf = { books: [], tags: [], ornament: null }
    const i = shelves.push(shelf) - 1
    x = EDGE
    tagEnd = 0
    room = width - EDGE
    // Every other shelf has something on it besides books, swapping sides as it goes down.
    if (i % 2 === 1 && width > 330) {
      const name = ORNAMENT_NAMES[((i - 1) / 2) % ORNAMENT_NAMES.length]
      const w = ORNAMENTS[name][0] * 2 + 12
      if (i % 4 === 1) {
        shelf.ornament = { name, x: width - EDGE - w + 6 }
        room -= w + 8
      } else {
        shelf.ornament = { name, x: EDGE + 4 }
        x += w + 10
      }
    }
  }
  open()

  for (const g of groups) {
    let first = true
    let named = false
    for (const [i, book] of g.books.entries()) {
      const { w, h } = spineSize(book, shelfHeight)
      if (first && x > EDGE && shelf!.books.length) x = Math.max(x + 14, g.label ? tagEnd + 10 : 0)
      const last = shelf!.books.at(-1)?.book
      if (!first && last && (last.set ?? null) !== (book.set ?? null)) x += APART
      // A set that fits on the next shelf in one piece goes there, unless that would leave a big hole here.
      if (book.set && last && last.set !== book.set && room - x < Math.max(100, width * 0.16)) {
        const end = g.books.findIndex((b, j) => j > i && b.set !== book.set)
        const whole = g.books.slice(i, end < 0 ? undefined : end).reduce((sum, b) => sum + spineSize(b, shelfHeight).w + 2, 0)
        if (x + whole > room && whole < width - 2 * EDGE - 100) {
          open()
          named = false
        }
      }
      const tagW = g.label ? TAG_WIDTH(g.label) : 0
      if (x + (first && g.label ? Math.max(w, Math.min(tagW, room - EDGE)) : w) > room && shelf!.books.length) {
        open()
        named = false
      }
      if (g.label && !named) {
        shelf!.tags.push({ text: g.label, x })
        tagEnd = x + tagW
        named = true
      }
      shelf!.books.push({ book, x, w, h, lean: false })
      // Now and then a hair of a gap, because nobody lines books up perfectly.
      x += w + (hash(book.id, 3) % 7 === 0 ? 2 : 0)
      first = false
    }
  }
  // The last book on an unfinished shelf leans on its neighbour, unless it is thick enough to stand by itself.
  const end = shelves.at(-1)!
  const [a, b] = end.books.slice(-2)
  if (b && b.w < 45 && room - x > b.h * 0.3) {
    b.lean = true
    b.x += Math.round(Math.min(a.h, b.h) * Math.sin(LEAN))
  }
  // A mostly empty last shelf gets some company.
  if (end.books.length && !end.ornament && room - x > 260) {
    // Three along from the shelves above and below, so there are never two the same in a row.
    const name = ORNAMENT_NAMES[(Math.floor((shelves.length - 1) / 2) + 2) % ORNAMENT_NAMES.length]
    end.ornament = { name, x: width - EDGE - ORNAMENTS[name][0] * 2 - 14 }
  }
  while (shelves.length < atLeast) open()
  return shelves
}
export const LEAN = (6 * Math.PI) / 180

/* ---------- Fitting a title on a spine ---------- */

/** `length` is how much of the spine the title may take up. */
export function fitTitle(title: string, w: number, length: number, wide: number): { text: string; size: number; lines: 1 | 2 } {
  const short = title.length > 26 ? title.split(/\s*[:;(]\s*/)[0] : title
  const text = short.length > 58 ? short.slice(0, 56).replace(/\s+\S*$/, '') + '…' : short
  const one = Math.min(w * 0.54, length / (text.length * wide), Math.max(18, Math.min(w * 0.28, 28)))
  // The longer line of the two, broken where that makes it shortest.
  const longer = Math.min(...[...text.matchAll(/ /g)].map(({ index: i }) => Math.max(i, text.length - i - 1)))
  const two = Math.min(w * 0.36, length / ((longer + 1) * wide), Math.max(15, Math.min(w * 0.24, 24)))
  return two > one && text.includes(' ') ? { text, size: Math.max(7, two), lines: 2 } : { text, size: Math.max(7, one), lines: 1 }
}
