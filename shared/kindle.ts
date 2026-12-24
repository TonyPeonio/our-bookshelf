import { splitSeries } from './match.ts'
import type { ImportItem, ReaderId } from './types.ts'

interface KindleRow {
  asin?: string
  title?: string
  authors?: string[] | string
  originType?: string
  resourceType?: string
  percentageRead?: number
  productUrl?: string
  /** READ once you've marked it as read on Amazon. */
  readStatus?: string
  /** A loan that has gone back. */
  returned?: boolean
  /** How many times you borrowed it. */
  borrowed?: number
}

export interface KindleBook extends ImportItem {
  percent: number
  /** How many times it was borrowed. */
  borrowed: number
}

/** Amazon writes authors as "Tolkien, J.R.R.:Lee, Alan:". */
export function kindleAuthors(raw: KindleRow['authors']): string {
  const names = (Array.isArray(raw) ? raw : [raw ?? ''])
    .flatMap((s) => String(s).split(':'))
    .map((s) => s.trim().replace(/^([^,]+),\s*([^,]+)$/, '$2 $1'))
    .filter(Boolean)
  return [...new Set(names)].slice(0, 3).join(', ')
}

/** A word Amazon puts on some books that isn't one we know, and how many books have it. Only given when no loans were spotted. */
export interface KindleMark {
  mark: string
  count: number
}

/** Amazon's Content Library says "Ku". Kindle Unlimited has been called Kindle+ since October 2026. */
const LOAN = /^ku$|kindle.?(unlimited|plus|\+)/i
/** Library loans come from Libby, and the rest are samples and the dictionaries that arrive with a Kindle. */
const LEAVE_OUT = /^(publiclibrarylending|personallending|sample|deviceregistration)$/

const CODES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#34': '"' }
/** Amazon leaves codes such as &amp; in some titles. */
const plain = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#39|#34);/g, (_, c: string) => CODES[c])

/** Reads what the Kindle helper copied. `loanMarks` are other words that mean Kindle Unlimited, if Amazon renames it again. */
export function parseKindle(text: string, reader: ReaderId, loanMarks: string[] = []): { books: KindleBook[]; kuNow: string[]; marks: KindleMark[]; old: boolean; uncounted: boolean } {
  let rows: KindleRow[]
  // The second bookmark could take returned loans for books you still have.
  let old = false
  // The third didn't count how often you borrowed a book.
  let uncounted = false
  let ku: string[] = []
  try {
    const data = JSON.parse(text)
    rows = Array.isArray(data) ? data : (data.items ?? data.itemsList)
    if (Array.isArray(data.ku)) ku = data.ku.map(String)
    old = data.v === 2
    uncounted = data.v === 3
    if (!Array.isArray(rows)) throw new Error('no items')
  } catch {
    throw new Error("That isn't a list from the Kindle bookmark. Click the bookmark on Amazon, press Copy my list, then paste here.")
  }
  const unlimited = new Set(ku)
  const seen = new Set<string>()
  const books: KindleBook[] = []
  const marks = new Map<string, number>()
  let spotted = false
  for (const r of rows) {
    if (!r.asin || !r.title || seen.has(r.asin) || /sample/i.test(r.resourceType ?? '')) continue
    const mark = String(r.originType ?? '').slice(0, 40)
    if (LEAVE_OUT.test(mark.replace(/[^a-z]/gi, '').toLowerCase())) continue
    seen.add(r.asin)
    const known = unlimited.has(r.asin) || LOAN.test(mark)
    spotted ||= known
    if (!known && mark && !/^purchased?$/i.test(mark)) marks.set(mark, (marks.get(mark) ?? 0) + 1)
    const isKu = known || loanMarks.includes(mark)
    // Anything else that has gone, such as a refund, was never yours to keep.
    if (r.returned && !isKu) continue
    const percent = Math.max(0, Math.min(100, Math.round(Number(r.percentageRead) || 0)))
    books.push({
      ...splitSeries(plain(r.title)),
      kind: isKu ? 'ku' : 'kindle',
      externalId: r.asin,
      authors: plain(kindleAuthors(r.authors)),
      coverUrl: /^https:\/\/[^/]*media-amazon\.com\/images\//.test(r.productUrl ?? '') ? r.productUrl : null,
      url: r.returned ? `https://www.amazon.com/dp/${encodeURIComponent(r.asin)}` : `https://read.amazon.com/?asin=${encodeURIComponent(r.asin)}`,
      format: 'Ebook',
      current: !r.returned,
      readers: [reader],
      percent,
      borrowed: isKu ? Math.max(1, Math.trunc(Number(r.borrowed)) || 1) : 0,
      // The last few percent are usually acknowledgements and "also by" pages.
      status: percent >= 95 || r.readStatus === 'READ' ? 'read' : isKu && percent > 0 ? 'reading' : null,
    })
  }
  return { books, kuNow: books.filter((b) => b.kind === 'ku' && b.current).map((b) => b.externalId), marks: spotted ? [] : [...marks].map(([mark, count]) => ({ mark, count })), old, uncounted }
}
