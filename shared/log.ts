import { countryCode } from './countries.ts'
import { dayComesFirst, parseDay } from './dates.ts'
import { toIsbn13 } from './isbn.ts'
import { authorKey, hash, ShelfIndex, splitSeries, titleKeys } from './match.ts'
import { volumeOf } from './titles.ts'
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
  times: 'Times read',
  rating: 'Rating',
  note: 'Notes or review',
  reader: 'Who read it',
  series: 'Series',
  seriesNo: 'Number in series',
  genre: 'Genre',
  pages: 'Pages',
  isbn: 'ISBN',
  year: 'Year published',
  country: "Author's country",
  format: 'Format',
  where: 'Where it came from',
  owned: 'Do we own it',
} as const
export type Field = keyof typeof FIELDS
export type Mapping = Record<string, Field | ''>

// Checked in order, so "Date Read" is a date before "Read" is a yes or no.
const HEADER_WORDS: [Field | '', RegExp][] = [
  ['times', /^((number|no|#) of |how many )?times( i| we)?( ve| have)?( read( it)?)?$|^read count$|^((number|no|#) of )?reads$/],
  ['', /average|avg|\bcount\b|date added|owned copies|position|times read|pages read|current page|cover|link|url|\bid\b|setting|set in/],
  ['isbn', /\bisbn/],
  ['dnf', /\bdnf\b|did ?(n t|nt|not) finish|abandon|gave up/],
  ['country', /countr|nationalit/],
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
  // Somewhere among the feelings there is often a "DNF".
  ['status', /status|shelf|shelves|^read( it)?$|^done$|^feelings?$/],
  ['genre', /genre|category|categories/],
  ['pages', /\bpages?\b|length/],
  ['format', /format|medium|binding|edition|^type$/],
  ['where', /source|where|location|platform|borrowed|library|^from$|acqui/],
  ['note', /note|review|comment|thought|opinion|summary/],
]

const word = (c: Cell) => (c instanceof Date || c === null || c === undefined ? '' : String(c).replace(/\s+/g, ' ').trim())
const headerKey = (h: string) => h.toLowerCase().replace(/[^\p{L}\p{N}#]+/gu, ' ').trim()

function guessField(header: string): Field | '' | null {
  const key = headerKey(header)
  if (!key) return ''
  return HEADER_WORDS.find(([, re]) => re.test(key))?.[0] ?? null
}

const filled = (c: Cell) => c instanceof Date || !!word(c)
/** Columns of ticks are often filled in all the way down, far below the last book. */
const saysSomething = (r: Cell[]) => r.some((c) => typeof c !== 'boolean' && filled(c))
const NAME = /^(full )?names?$/

/**
 * Where each list in a sheet starts. Some people keep a second list, such as what to read next, to the right of the first.
 * It gives itself away by having titles and authors of its own, after a gap or below a heading of its own.
 */
function listStarts(heads: string[], above: string[]): number[] {
  const fields = heads.map((h) => guessField(h))
  const isTitle = (i: number) => fields[i] === 'title' && !NAME.test(headerKey(heads[i]))
  const starts = [0]
  let last = heads.findIndex((_, i) => isTitle(i))
  if (last < 0) return starts
  for (let i = last + 2; i < heads.length; i++) {
    if (!isTitle(i) || ![1, 2, 3].some((d) => fields[i + d]?.startsWith('author'))) continue
    let start = i
    while (start > last + 1 && heads[start - 1] && !above[start]) start--
    if (start <= last + 1) continue
    starts.push(start)
    last = i
  }
  return starts
}

/** Finds the lists in a sheet, and the headings of each, which are often below a title or a blank line. */
export function readLogs(raw: RawSheet): LogSheet[] {
  const rows = raw.rows.filter(saysSomething)
  if (!rows.length) return []
  let best = 0
  let bestScore = 0
  rows.slice(0, 15).forEach((r, i) => {
    const fields = new Set(r.map((c) => (typeof c === 'string' && c.length < 40 ? guessField(c) : null)).filter(Boolean))
    const score = fields.size + (fields.has('title') ? 1 : 0)
    if (score > bestScore) [best, bestScore] = [i, score]
  })
  const width = Math.max(...rows.map((r) => r.length))
  const columns = Array.from({ length: width }, (_, i) => i)
  const headed = bestScore >= 2
  const heads = columns.map((i) => (headed ? word(rows[best][i]) : ''))
  const above = columns.map((i) => (headed && best > 0 ? word(rows[best - 1][i]) : ''))
  let body = rows.slice(best + 1)
  if (!headed) {
    // No headings. A lone line above a list with several columns is only the list's name.
    const start = rows.findIndex((r) => r.filter(filled).length > 1)
    body = rows.slice(start > 0 && start < 4 ? start : 0)
  }
  const starts = listStarts(heads, above)
  const names = new Set<string>()
  return starts.flatMap((from, n) => {
    const to = starts[n + 1] ?? width
    const used = new Map<string, number>()
    const headers = columns.slice(from, to).map((i) => {
      const base = heads[i] || `Column ${i + 1}`
      const times = (used.get(base) ?? 0) + 1
      used.set(base, times)
      return times > 1 ? `${base} (${times})` : base
    })
    // Its name is above it, or above the gap before it.
    const label = n ? above.slice(heads[from - 1] ? from : from - 1, from + 4).find(Boolean) : raw.name
    const name = label && !names.has(label) ? label : `${raw.name} (${n + 1})`
    names.add(name)
    const own = body.map((r) => r.slice(from, to)).filter(saysSomething)
    return own.length ? [{ name, headers, rows: own }] : []
  })
}

/** How many titles a list has. */
export const titlesIn = (s: LogSheet, mapping: Mapping): number => {
  const at = s.headers.findIndex((h) => mapping[h] === 'title')
  return at < 0 ? 0 : s.rows.filter((r) => filled(r[at])).length
}

/** Two headings in the same list can't both be the title. In different lists they can. */
export const inOneList = (sheets: LogSheet[], a: string, b: string): boolean => sheets.some((s) => s.headers.includes(a) && s.headers.includes(b))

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
const WISHES = /tbr|want|wish|to.?(be.?)?read|unread|up next/i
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
  for (const h of headers) {
    const said = column(sheets, h).map(word).filter(Boolean)
    const others = headers.filter((o) => o !== h && inOneList(sheets, h, o))
    // "Name", next to a column of titles, is the author's.
    if (map[h] === 'title' && NAME.test(headerKey(h)) && mostly(said, likeName) && others.some((o) => map[o] === 'title') && !others.some((o) => map[o]?.startsWith('author'))) {
      map[h] = 'author'
    }
    // "Series" can hold the number, with the name of the series in the next column.
    if (map[h] === 'series' && mostly(said, (s) => /^#?\d+(\.\d+)?$/.test(s) || NO.test(s)) && said.some((s) => /\d/.test(s))) map[h] = 'seriesNo'
    // Ticks without a heading, in a list of books to read, are for the ones that have been read since.
    const lists = sheets.filter((s) => s.headers.includes(h) && s.headers.some((o) => map[o] === 'title'))
    const ticks = /^Column \d+$/.test(h) ? column(lists, h).filter(filled) : []
    if (ticks.length && ticks.every((c) => typeof c === 'boolean') && lists.every((s) => WISHES.test(s.name) && !s.headers.some((o) => map[o] === 'status'))) map[h] = 'status'
  }
  // Two columns can't both be the title. The first one keeps the job, and ISBN-13 beats ISBN-10.
  const taken = new Set<string>()
  const order = [...headers].sort((a, b) => Number(/isbn\D*13/i.test(b)) - Number(/isbn\D*13/i.test(a)))
  order.forEach((h, i) => {
    if (map[h] && order.slice(0, i).some((o) => map[o] === map[h] && inOneList(sheets, h, o))) map[h] = ''
    if (map[h]) taken.add(map[h])
  })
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

/** Everything in a spreadsheet that looks like a list of books, and what its columns seem to mean. */
export function openLog(raw: RawSheet[], names: string[] = []): { lists: LogSheet[]; mapping: Mapping } {
  const all = raw.flatMap(readLogs)
  const first = guessMapping(all, names)
  // A tab without a single title is for sums and charts.
  const lists = all.filter((s) => titlesIn(s, first))
  return lists.length ? { lists, mapping: guessMapping(lists, names) } : { lists: all, mapping: first }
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

/** "Austen, Jane" is Jane Austen, but "Neil Gaiman, Terry Pratchett" is two people. */
const flipName = (s: string) => {
  const names = s.replace(/[\s,&]+(and )?(more|others|et al\.?)$/i, '')
  const m = names.match(/^([^,]+),\s*([^,]+)$/)
  const two = m && /^(?!(?:le|la|de|du|di|da|del|van|von|der|den|st|al|el)\b)\S+\s+\S/i.test(m[1]) && /\S\s+\S/.test(m[2])
  return m && !two ? `${m[2]} ${m[1]}` : names
}

export interface LogOptions {
  readers: Reader[]
  /** Whose log this is, when no column says. */
  reader: ReaderId
  /** What a row means when nothing says whether it was read. */
  fallback: Status
}

/** A row, and every day it says the book was finished. */
type LogRow = ImportItem & { days: string[] }

export function logToItems(sheets: LogSheet[], mapping: Mapping, opts: LogOptions): ImportItem[] {
  const headersFor = (f: Field) => Object.keys(mapping).filter((h) => mapping[h] === f)
  const fieldCells = (f: Field) => headersFor(f).flatMap((h) => column(sheets, h))
  const top = Math.max(0, ...fieldCells('rating').map((c) => ratingNumber(c)?.value ?? 0))
  const scale = top <= 5 ? 5 : top <= 10 ? 10 : 100
  const dayFirst = dayComesFirst([...fieldCells('finished'), ...fieldCells('started')])
  const items = new Map<string, LogRow>()
  const each = (['reader1', 'reader2'] as const).map((f) => fieldCells(f))
  const mostOf = each.map((cells) => Math.max(0, ...cells.map((c) => (c instanceof Date ? 0 : (ratingNumber(c)?.value ?? 0))).filter((n) => n <= 10)))
  const joined = !headersFor('author').length && !headersFor('authorLast').length && mostly(fieldCells('title').map(word).filter(Boolean), isJoined)

  for (const sheet of sheets) {
    const at = Object.fromEntries(
      (Object.keys(FIELDS) as Field[]).map((f) => [f, sheet.headers.findIndex((h) => mapping[h] === f)]),
    ) as Record<Field, number>
    const yearHint = Number(sheet.name.match(/\b(19|20)\d{2}\b/)?.[0]) || undefined
    const sheetStatus = WISHES.test(sheet.name)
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
      const times = parseInt(word(get('times')), 10)
      let status = readStatus(get('status')) ?? sheetStatus
      if (!status || (status === 'want' && finishedOn)) {
        status = finishedOn || times > 0 ? 'read' : startedOn ? 'reading' : opts.fallback
      }
      const gaveUp = word(get('dnf'))
      if (gaveUp && !NO.test(gaveUp)) status = 'stopped'
      const r = ratingNumber(get('rating'))
      const rating = r ? Math.min(10, Math.max(1, Math.round((r.value / (r.outOf ?? scale)) * 10))) : null

      const who = word(get('reader')).toLowerCase()
      const mentioned = opts.readers.filter((x) => who.includes(x.name.toLowerCase())).map((x) => x.id)
      const readers: ReaderId[] = /both|all|us\b|together/.test(who) ? [1, 2] : mentioned.length ? mentioned : [opts.reader]

      const where = word(get('where'))
      const format = word(get('format'))
      const onShelf = !/audio|e-?book|kindle|digital/i.test(format)
      const series = word(get('series'))
      const seriesNo = word(get('seriesNo')).replace(/^#/, '')
      const owned = word(get('owned')).toLowerCase()
      const pages = parseInt(word(get('pages')).replace(/[, ]/g, ''), 10)
      const year = Number(parseDay(get('year'))?.slice(0, 4))
      const { full } = titleKeys(rawTitle)
      const item: ImportItem = {
        kind: 'log',
        externalId: '',
        title: named.title.slice(0, 400),
        authors,
        series: (NO.test(series) ? '' : series.slice(0, 200)) || named.series,
        seriesNo: (NO.test(seriesNo) && seriesNo !== '0' ? '' : seriesNo.slice(0, 20)) || named.seriesNo,
        isbn: toIsbn13(get('isbn')),
        pages: pages > 0 && pages < 20000 ? pages : null,
        year: year || null,
        genre: word(get('genre')).slice(0, 60) || null,
        country: countryCode(word(get('country'))),
        format: [format, where].filter(Boolean).join(', ').slice(0, 60) || null,
        readers,
        status,
        startedOn,
        finishedOn: finishedOn ?? (status === 'read' && yearHint ? String(yearHint) : null),
        rating,
        note: word(get('note')).slice(0, 4000) || null,
        ...(times > 1 && times < 1000 ? { times } : {}),
        atHome: /^(y|yes|true|x|1|✓|✔|own(ed)?)/.test(owned) || (onShelf && /\b(own(ed)?|bought|purchased?|home|our shelf|my shelf|gift)\b/i.test(where)),
      }
      // Books that share a title have their number in the id. The first goes without, as it always has.
      const volume = volumeOf(rawTitle, item.series, item.seriesNo)
      const which = volume && volume !== '1' ? '|' + volume : ''
      const idFor = (who: ReaderId[]) => hash(`${who.join()}|${full}|${authorKey(authors)}${which}`).toString(36)
      item.externalId = idFor(readers)
      const keep = (i: ImportItem) => {
        const before = items.get(i.externalId)
        const now = { ...i, days: i.status === 'read' && i.finishedOn ? [i.finishedOn] : [] }
        items.set(i.externalId, before ? secondReading(before, now) : now)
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
      if (!said.length) keep({ ...item, status: null, startedOn: null, finishedOn: null, rating: null, times: null })
      for (const { id, mine } of said) {
        // Dates, ratings and notes elsewhere on the row belong to the log's owner, or to the only one who read it.
        const owns = said.length === 1 || id === opts.reader
        keep({
          ...item, externalId: idFor([id]), readers: [id], status: mine.status,
          startedOn: owns ? item.startedOn : null, finishedOn: mine.finishedOn ?? (owns ? finishedOn : null),
          rating: mine.rating ?? (owns ? item.rating : null), note: owns ? item.note : null, times: owns ? item.times : null,
        })
      }
    }
  }
  return foldTogether([...items.values()]).map(({ days, times, ...i }) => {
    const n = Math.max(days.length, times ?? 0)
    return n > 1 ? { ...i, times: n } : i
  })
}

/** A book can still be on the list of books to read long after it was read. It's one book, and the reading counts. */
function foldTogether(items: LogRow[]): LogRow[] {
  const kept = new Map<string, LogRow>()
  const indexes = new Map<string, ShelfIndex>()
  for (const i of items) {
    const who = i.readers.join()
    const index = indexes.get(who) ?? new ShelfIndex()
    indexes.set(who, index)
    const before = kept.get(index.find(i) ?? '')
    if (before) kept.set(before.externalId, { ...secondReading(before, i), externalId: before.externalId })
    else {
      kept.set(i.externalId, i)
      index.add({ ...i, id: i.externalId, isbn: i.isbn ?? null })
    }
  }
  return [...kept.values()]
}

/** The same book on two rows is a re-read: keep the latest date and anything only one row knows. */
function secondReading(a: LogRow, b: LogRow): LogRow {
  const wish = (i: ImportItem) => i.status === 'want'
  const [old, fresh] = wish(a) !== wish(b) ? (wish(a) ? [a, b] : [b, a]) : (a.finishedOn ?? '') > (b.finishedOn ?? '') ? [b, a] : [a, b]
  const out: LogRow = { ...fresh }
  for (const k of Object.keys(old) as (keyof LogRow)[]) {
    if (out[k] === null || out[k] === undefined || out[k] === '') out[k] = old[k] as never
  }
  if (a.status === 'read' || b.status === 'read') out.status = 'read'
  out.atHome = a.atHome || b.atHome
  // Only another day is another reading. The same book is often on two lists, and "2024" can be the same day as "2024-03-18".
  out.days = [...a.days, ...b.days].filter((d, i, all) => !all.some((o, n) => n !== i && o.startsWith(d) && (o !== d || n < i)))
  return out
}
