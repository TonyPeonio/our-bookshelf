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
  ['status', /status|shelf|shelves|^read( it)?$|^done$|^dnf$/],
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
  const body = bestScore >= 2 ? rows.slice(best + 1) : rows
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

/** Best guess at what each column means. Every guess can be changed on screen. */
export function guessMapping(sheets: LogSheet[]): Mapping {
  const headers = [...new Set(sheets.flatMap((s) => s.headers))]
  const map: Mapping = Object.fromEntries(headers.map((h) => [h, guessField(h) ?? '']))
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
    const best = headers.filter((h) => !map[h]).sort((a, b) => score(b) - score(a))[0]
    if (best && score(best) > 0) map[best] = 'title'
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
      const rawTitle = word(get('title'))
      if (!rawTitle || !/[\p{L}\p{N}]/u.test(rawTitle)) continue
      const named = splitSeries(rawTitle)
      const authors = (
        word(get('author'))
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
      const externalId = hash(`${readers.join()}|${full}|${authorKey(authors)}`).toString(36)
      const item: ImportItem = {
        kind: 'log',
        externalId,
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
      const before = items.get(externalId)
      items.set(externalId, before ? secondReading(before, item) : item)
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
