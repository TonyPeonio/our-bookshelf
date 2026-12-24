import { dayComesFirst, parseDay } from './dates.ts'
import { toIsbn13 } from './isbn.ts'
import { authorKey, hash, splitSeries, titleKeys } from './match.ts'
import type { ImportItem, Reader, ReaderId, Status } from './types.ts'

export type Cell = string | number | boolean | Date | null | undefined
export interface RawSheet {
  name: string
  rows: Cell[][]
}
export interface LogSheet {
  name: string
  headers: string[]
  rows: Cell[][]
}

/** What a column of a book log can mean. The order is the order shown in the menu. */
export const FIELDS = {
  title: 'Title',
  author: 'Author',
  authorFirst: "Author's first name",
  authorLast: "Author's last name",
  status: 'Read or not',
  reader1: 'Read by the first reader',
  reader2: 'Read by the second reader',
  dnf: 'Gave up on it',
  finished: 'Date finished',
  started: 'Date started',
  rating: 'Rating',
  note: 'Notes or review',
  reader: 'Who read it',
  series: 'Series',
  seriesNo: 'Number in series',
  genre: 'Genre',
  pages: 'Pages',
  isbn: 'ISBN',
  year: 'Year published',
  format: 'Format',
  where: 'Where it came from',
  owned: 'Do we own it',
} as const
export type Field = keyof typeof FIELDS
export type Mapping = Record<string, Field | ''>

// Checked in order, so "Date Read" is a date before "Read" is a yes or no.
const HEADER_WORDS: [Field | '', RegExp][] = [
  ['', /average|avg|count|date added|owned copies|position|times read|pages read|current page|cover|link|url|\bid\b/],
  ['isbn', /\bisbn/],
  ['dnf', /\bdnf\b|did ?(n t|nt|not) finish|abandon|gave up/],
  ['authorFirst', /author.*\bfirst\b|^first name$/],
  ['authorLast', /author.*\blast\b|^last name$|^surname$/],
  ['', /additional author|author l ?f/],
  ['author', /\bauthors?\b|^writer$|^by$|written by/],
  ['seriesNo', /(series|book|vol\w*|installment).*(#|\bno\b|num|order)|^#$|^volume$/],
  ['series', /series/],
  ['started', /start|began|begun/],
  ['finished', /finish|complet|date read|read date|read on|\bend(ed)?\b|^date$|^month( read)?$|^year read$|^when$/],
  ['', /publisher|imprint/],
  ['year', /publi|release|^pub\b/],
  ['title', /^(book )?(title|name)s?$|^books?$|title|book name/],
  ['rating', /rating|\bstars?\b|score|hearts|out of (5|10)/],
  ['reader', /^(reader|who|who read( it)?|read by|person|whose)$/],
  ['owned', /\bown(ed)?\b/],
  ['status', /status|shelf|shelves|^read( it)?$|^done$/],
  ['genre', /genre|category|categories/],
  ['pages', /\bpages?\b|length/],
  ['format', /format|medium|binding|edition|^type$/],
  ['where', /source|where|location|platform|borrowed|library|^from$/],
  ['note', /note|review|comment|thought|opinion|summary/],
]

const word = (c: Cell) => (c instanceof Date || c === null || c === undefined ? '' : String(c).replace(/\s+/g, ' ').trim())
const headerKey = (h: string) => h.toLowerCase().replace(/[^\p{L}\p{N}#]+/gu, ' ').trim()

function guessField(header: string): Field | '' | null {
  const key = headerKey(header)
  if (!key) return ''
  return HEADER_WORDS.find(([, re]) => re.test(key))?.[0] ?? null
}

/** Finds the heading row, which is often below a title or a blank line. */
export function readLog(raw: RawSheet): LogSheet | null {
  const rows = raw.rows.filter((r) => r.some((c) => word(c) || c instanceof Date))
  if (!rows.length) return null
  let best = 0
  let bestScore = 0
  rows.slice(0, 15).forEach((r, i) => {
    const fields = new Set(r.map((c) => (typeof c === 'string' && c.length < 40 ? guessField(c) : null)).filter(Boolean))
    const score = fields.size + (fields.has('title') ? 1 : 0)
    if (score > bestScore) [best, bestScore] = [i, score]
  })
  const width = Math.max(...rows.map((r) => r.length))
  const used = new Map<string, number>()
  const headers = Array.from({ length: width }, (_, i) => {
    const base = (bestScore >= 2 && word(rows[best][i])) || `Column ${i + 1}`
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    return n > 1 ? `${base} (${n})` : base
  })
  let body = rows.slice(best + 1)
  if (bestScore < 2) {
    // No headings. A lone line above a list with several columns is only the list's name.
    const filled = (r: Cell[]) => r.filter((c) => word(c) || c instanceof Date).length
    const start = rows.findIndex((r) => filled(r) > 1)
    body = rows.slice(start > 0 && start < 4 ? start : 0)
  }
  return body.length ? { name: raw.name, headers, rows: body } : null
}

const column = (sheets: LogSheet[], header: string): Cell[] =>
  sheets.flatMap((s) => {
    const i = s.headers.indexOf(header)
    return i < 0 ? [] : s.rows.map((r) => r[i])
  })

export function samples(sheets: LogSheet[], header: string): string[] {
  const seen = new Set(column(sheets, header).map((c) => (c instanceof Date ? (parseDay(c) ?? '') : word(c))).filter(Boolean))
  return [...seen].slice(0, 3)
}

/** "Jane Austen" or "J.R.R. Tolkien", but not "The Way of Kings". */
const likeName = (s: string) => /^(?!(?:the|a|an)\s)\p{Lu}[\p{L}.'’-]*(?:\s+[\p{L}.'’-]+){1,4}$/iu.test(s) && !/\b(and|of|in|on|to|for)\b/i.test(s)
const mostly = <T,>(list: T[], is: (t: T) => boolean) => list.length > 0 && list.filter(is).length / list.length >= 0.6
const NO = /^(no?|false|0|-+|n\/a|none|✗|✘|❌)$/i
const YES_NO = /^(y(es)?|no?|true|false|x|0|1|-+|✓|✔|✅|☑|✗|✘|❌)$/i

/** Which reader a heading like "Wren", "Wren's rating" or "Wren read" is about. */
function readerOf(header: string, names: string[]): Field | null {
  const key = headerKey(header)
  const i = names.findIndex((n) => {
    const name = headerKey(n)
    return name && new RegExp(`^(has )?${name}( s)?( has)?( read( it)?| finished| done| rating| status| score| stars)?$`).test(key)
  })
  return i < 0 ? null : i ? 'reader2' : 'reader1'
}

/** Best guess at what each column means. Every guess can be changed on screen. */
export function guessMapping(sheets: LogSheet[], names: string[] = []): Mapping {
  const headers = [...new Set(sheets.flatMap((s) => s.headers))]
  const map: Mapping = Object.fromEntries(headers.map((h) => [h, readerOf(h, names) ?? guessField(h) ?? '']))
  // "Own/Library/KU" says where a book came from. A real "Own" column says yes or no.
  for (const h of headers) {
    if (map[h] !== 'owned') continue
    const cells = column(sheets, h).map(word).filter(Boolean)
    if (cells.length && !mostly(cells, (c) => YES_NO.test(c)) && !Object.values(map).includes('where')) map[h] = 'where'
  }
  // A "Read" column can hold ticks or dates. The contents say which.
  for (const h of headers) {
    if (map[h] !== 'status') continue
    const cells = column(sheets, h).filter((c) => word(c) || c instanceof Date)
    const dayFirst = dayComesFirst(cells)
    const dates = cells.filter((c) => parseDay(c, { dayFirst })).length
    if (cells.length && dates / cells.length > 0.6) map[h] = 'finished'
  }
  // A column that only counts 1, 2, 3 down the page is numbering the rows, not a series.
  for (const h of headers) {
    if (map[h] !== 'seriesNo') continue
    const numbers = column(sheets, h).map((c) => Number(word(c) || NaN)).filter((n) => !Number.isNaN(n))
    if (numbers.length > 2 && numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1)) map[h] = ''
  }
  // Two columns can't both be the title. The first one keeps the job, and ISBN-13 beats ISBN-10.
  const taken = new Set<string>()
  const order = [...headers].sort((a, b) => Number(/isbn\D*13/i.test(b)) - Number(/isbn\D*13/i.test(a)))
  for (const h of order) {
    if (!map[h]) continue
    if (taken.has(map[h])) map[h] = ''
    else taken.add(map[h])
  }
  if (!taken.has('title')) {
    // No heading says "title", so take the column with the longest, least repeated text.
    const score = (h: string) => {
      const texts = column(sheets, h).filter((c) => typeof c === 'string' && c.trim()) as string[]
      if (texts.length < 2) return 0
      return (new Set(texts).size / texts.length) * Math.min(30, texts.reduce((n, t) => n + t.length, 0) / texts.length)
    }
    const names = (h: string) => mostly(column(sheets, h).map(word).filter(Boolean), likeName)
    const free = headers.filter((h) => !map[h] && score(h) >= 3)
    let best = [...free].sort((a, b) => score(b) - score(a))[0]
    // Authors' names are often longer than titles. Titles come first in most lists.
    if (best && names(best) && !taken.has('author')) best = free[0]
    if (best) {
      map[best] = 'title'
      const author = free.find((h) => h !== best && names(h))
      if (author && !taken.has('author') && !taken.has('authorLast')) map[author] = 'author'
    }
    // With no headings at all, dates and small numbers speak for themselves.
    for (const h of headers.filter((h) => !map[h] && /^Column \d+$/.test(h))) {
      const cells = column(sheets, h).filter((c) => word(c) || c instanceof Date)
      const numbers = cells.map((c) => ratingNumber(c)?.value ?? NaN)
      const has = (f: Field) => Object.values(map).includes(f)
      if (!has('finished') && mostly(cells, (c) => (c instanceof Date || /\D/.test(word(c))) && !!parseDay(c, { dayFirst: dayComesFirst(cells) }))) map[h] = 'finished'
      else if (!has('rating') && numbers.length > 1 && numbers.every((n) => n <= 10) && !numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1)) map[h] = 'rating'
    }
  }
  return map
}

export function readStatus(raw: Cell): Status | null {
  if (typeof raw === 'boolean') return raw ? 'read' : 'want'
  const s = word(raw).toLowerCase()
  if (!s) return null
  if (/dnf|did ?n.?t finish|did not finish|abandon|stopped|gave up|paused|aside|quit/.test(s)) return 'stopped'
  if (/to.?(be.?)?read|tbr|want|wish|unread|not (yet|started|read)|^no?$|false|plan|next|upcoming|^0$/.test(s)) return 'want'
  if (/reading|progress|current|started/.test(s)) return 'reading'
  if (/read|finish|done|complete|^y(es)?$|^x$|✓|✔|✅|☑|true|^1$/.test(s)) return 'read'
  return null
}

function ratingNumber(raw: Cell): { value: number; outOf: number | null } | null {
  if (typeof raw === 'number') return raw > 0 ? { value: raw, outOf: null } : null
  const s = word(raw)
  if (!s) return null
  const stars = (s.match(/[★⭐♥❤🌟]/gu) ?? []).length || (/^\*+$/.test(s) ? s.length : 0)
  if (stars) return { value: stars + (/[½]|1\/2/.test(s) ? 0.5 : 0), outOf: 5 }
  const m = s.replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(½)?\s*(?:(?:\/|out of)\s*(\d+))?/)
  if (!m) return null
  const value = +m[1] + (m[2] ? 0.5 : 0)
  return value > 0 ? { value, outOf: m[3] ? +m[3] : null } : null
}

/** One cell saying what one person made of a book: a tick, a date, some stars or a word. */
function oneReader(raw: Cell, most: number, day: { dayFirst?: boolean; yearHint?: number }) {
  const s = word(raw)
  if (!(raw instanceof Date) && (!s || NO.test(s))) return null
  // Ticks written as 1 are not one-star reviews.
  const r = most > 1 ? ratingNumber(raw) : null
  if (r && r.value <= (r.outOf ?? 10)) return { status: 'read' as Status, finishedOn: null, rating: Math.min(10, Math.max(1, Math.round((r.value / (r.outOf ?? (most <= 5 ? 5 : 10))) * 10))) }
  const finishedOn = raw instanceof Date || /\d/.test(s) ? parseDay(raw, day) : null
  return { status: finishedOn ? ('read' as Status) : (readStatus(raw) ?? 'read'), finishedOn, rating: null }
}

/** "Emma by Jane Austen" or "Emma - Jane Austen", when that is how a whole list is written. */
const JOINED = /^(.+?)(?:\s+by\s+|\s+[-–—]\s+)([^-–—]+)$/i
const isJoined = (s: string) => {
  const m = s.match(JOINED)
  return !!m && (likeName(m[2]) || /^\p{Lu}[\p{L}.]+$/u.test(m[2]))
}

const flipName = (s: string) => s.replace(/^([^,]+),\s*([^,]+)$/, '$2 $1')

export interface LogOptions {
  readers: Reader[]
  /** Whose log this is, when no column says. */
  reader: ReaderId
  /** What a row means when nothing says whether it was read. */
  fallback: Status
}

export function logToItems(sheets: LogSheet[], mapping: Mapping, opts: LogOptions): ImportItem[] {
  const headerFor = (f: Field) => Object.keys(mapping).find((h) => mapping[h] === f)
  const fieldCells = (f: Field) => {
    const h = headerFor(f)
    return h ? column(sheets, h) : []
  }
  const top = Math.max(0, ...fieldCells('rating').map((c) => ratingNumber(c)?.value ?? 0))
  const scale = top <= 5 ? 5 : top <= 10 ? 10 : 100
  const dayFirst = dayComesFirst([...fieldCells('finished'), ...fieldCells('started')])
  const items = new Map<string, ImportItem>()
  const each = (['reader1', 'reader2'] as const).map((f) => fieldCells(f))
  const mostOf = each.map((cells) => Math.max(0, ...cells.map((c) => (c instanceof Date ? 0 : (ratingNumber(c)?.value ?? 0))).filter((n) => n <= 10)))
  const joined = !headerFor('author') && !headerFor('authorLast') && mostly(fieldCells('title').map(word).filter(Boolean), isJoined)

  for (const sheet of sheets) {
    const at = Object.fromEntries(
      (Object.keys(FIELDS) as Field[]).map((f) => [f, sheet.headers.findIndex((h) => mapping[h] === f)]),
    ) as Record<Field, number>
    const yearHint = Number(sheet.name.match(/\b(19|20)\d{2}\b/)?.[0]) || undefined
    const sheetStatus = /tbr|want|wish|to.?(be.?)?read|unread/i.test(sheet.name)
      ? 'want'
      : /dnf|did not finish/i.test(sheet.name)
        ? 'stopped'
        : /currently|reading now|in progress/i.test(sheet.name)
          ? 'reading'
          : null

    for (const row of sheet.rows) {
      const get = (f: Field): Cell => (at[f] < 0 ? null : row[at[f]])
      const cell = word(get('title'))
      const [, joinedTitle, joinedAuthor] = (joined && isJoined(cell) && cell.match(JOINED)) || []
      const rawTitle = joinedTitle ?? cell
      if (!rawTitle || !/[\p{L}\p{N}]/u.test(rawTitle)) continue
      const named = splitSeries(rawTitle)
      const authors = (
        (joinedAuthor ?? word(get('author')))
          .split(/\s*[;|]\s*/)
          .map(flipName)
          .join(', ') || [word(get('authorFirst')), word(get('authorLast'))].filter(Boolean).join(' ')
      ).slice(0, 300)
      // A totals row can put its count under the title. "1984" is a real title, but it has an author.
      if (!authors && (/^\d+$/.test(rawTitle) || row.some((c) => /^(grand )?(totals?|sum|count|average|books read)\b/i.test(word(c))))) continue

      const finishedOn = parseDay(get('finished'), { dayFirst, yearHint })
      const startedOn = parseDay(get('started'), { dayFirst, yearHint })
      let status = readStatus(get('status')) ?? sheetStatus
      if (!status || (status === 'want' && finishedOn)) {
        status = finishedOn ? 'read' : startedOn ? 'reading' : opts.fallback
      }
      const gaveUp = word(get('dnf'))
      if (gaveUp && !NO.test(gaveUp)) status = 'stopped'
      const r = ratingNumber(get('rating'))
      const rating = r ? Math.min(10, Math.max(1, Math.round((r.value / (r.outOf ?? scale)) * 10))) : null

      const who = word(get('reader')).toLowerCase()
      const mentioned = opts.readers.filter((x) => who.includes(x.name.toLowerCase())).map((x) => x.id)
      const readers: ReaderId[] = /both|all|us\b|together/.test(who) ? [1, 2] : mentioned.length ? mentioned : [opts.reader]

      const where = word(get('where'))
      const owned = word(get('owned')).toLowerCase()
      const pages = parseInt(word(get('pages')).replace(/[, ]/g, ''), 10)
      const year = Number(parseDay(get('year'))?.slice(0, 4))
      const { full } = titleKeys(rawTitle)
      const idFor = (who: ReaderId[]) => hash(`${who.join()}|${full}|${authorKey(authors)}`).toString(36)
      const item: ImportItem = {
        kind: 'log',
        externalId: idFor(readers),
        title: named.title.slice(0, 400),
        authors,
        series: word(get('series')).slice(0, 200) || named.series,
        seriesNo: word(get('seriesNo')).replace(/^#/, '').slice(0, 20) || named.seriesNo,
        isbn: toIsbn13(get('isbn')),
        pages: pages > 0 && pages < 20000 ? pages : null,
        year: year || null,
        genre: word(get('genre')).slice(0, 60) || null,
        format: (where || word(get('format'))).slice(0, 60) || null,
        readers,
        status,
        startedOn,
        finishedOn: finishedOn ?? (status === 'read' && yearHint ? String(yearHint) : null),
        rating,
        note: word(get('note')).slice(0, 4000) || null,
        atHome: /^(y|yes|true|x|1|✓|✔|own(ed)?)/.test(owned) || /\b(own(ed)?|bought|home|our shelf|my shelf|gift)\b/i.test(where),
      }
      const keep = (i: ImportItem) => {
        const before = items.get(i.externalId)
        items.set(i.externalId, before ? secondReading(before, i) : i)
      }
      if (at.reader1 < 0 && at.reader2 < 0) {
        keep(item)
        continue
      }
      // A column for each of you: one entry each, for whoever has something in theirs.
      const said = ([1, 2] as const).flatMap((id) => {
        const mine = oneReader(get(`reader${id}`), mostOf[id - 1], { dayFirst, yearHint })
        return mine ? [{ id, mine }] : []
      })
      if (!said.length) keep({ ...item, status: null, startedOn: null, finishedOn: null, rating: null })
      for (const { id, mine } of said) {
        // Dates, ratings and notes elsewhere on the row belong to the log's owner, or to the only one who read it.
        const owns = said.length === 1 || id === opts.reader
        keep({
          ...item, externalId: idFor([id]), readers: [id], status: mine.status,
          startedOn: owns ? item.startedOn : null, finishedOn: mine.finishedOn ?? (owns ? finishedOn : null),
          rating: mine.rating ?? (owns ? item.rating : null), note: owns ? item.note : null,
        })
      }
    }
  }
  return [...items.values()]
}

/** The same book on two rows is a re-read: keep the latest date and anything only one row knows. */
function secondReading(a: ImportItem, b: ImportItem): ImportItem {
  const [old, fresh] = (a.finishedOn ?? '') > (b.finishedOn ?? '') ? [b, a] : [a, b]
  const out: ImportItem = { ...fresh }
  for (const k of Object.keys(old) as (keyof ImportItem)[]) {
    if (out[k] === null || out[k] === undefined || out[k] === '') out[k] = old[k] as never
  }
  if (a.status === 'read' || b.status === 'read') out.status = 'read'
  out.atHome = a.atHome || b.atHome
  return out
}
