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
}

export interface KindleBook extends ImportItem {
  percent: number
}

/** Amazon writes authors as "Tolkien, J.R.R.:Lee, Alan:". */
export function kindleAuthors(raw: KindleRow['authors']): string {
  const names = (Array.isArray(raw) ? raw : [raw ?? ''])
    .flatMap((s) => String(s).split(':'))
    .map((s) => s.trim().replace(/^([^,]+),\s*([^,]+)$/, '$2 $1'))
    .filter(Boolean)
  return [...new Set(names)].slice(0, 3).join(', ')
}

/** Reads what the Kindle helper copied. */
export function parseKindle(text: string, reader: ReaderId): { books: KindleBook[]; kuNow: string[] } {
  let rows: KindleRow[]
  let ku: string[] = []
  try {
    const data = JSON.parse(text)
    rows = Array.isArray(data) ? data : (data.items ?? data.itemsList)
    if (Array.isArray(data.ku)) ku = data.ku.map(String)
    if (!Array.isArray(rows)) throw new Error('no items')
  } catch {
    throw new Error("That isn't a list from the Kindle helper. Run the helper on read.amazon.com, press Copy, then paste here.")
  }
  const unlimited = new Set(ku)
  const seen = new Set<string>()
  const books: KindleBook[] = []
  for (const r of rows) {
    if (!r.asin || !r.title || seen.has(r.asin) || /sample/i.test(r.resourceType ?? '')) continue
    seen.add(r.asin)
    const isKu = unlimited.has(r.asin) || /unlimited/i.test(r.originType ?? '')
    if (isKu) unlimited.add(r.asin)
    const percent = Math.max(0, Math.min(100, Math.round(Number(r.percentageRead) || 0)))
    books.push({
      ...splitSeries(r.title),
      kind: isKu ? 'ku' : 'kindle',
      externalId: r.asin,
      authors: kindleAuthors(r.authors),
      coverUrl: /^https:\/\/[^/]*media-amazon\.com\/images\//.test(r.productUrl ?? '') ? r.productUrl : null,
      url: `https://read.amazon.com/?asin=${encodeURIComponent(r.asin)}`,
      format: 'Ebook',
      current: true,
      readers: [reader],
      percent,
      // The last few percent are usually acknowledgements and "also by" pages.
      status: percent >= 95 ? 'read' : isKu && percent > 0 ? 'reading' : null,
    })
  }
  return { books, kuNow: books.filter((b) => b.kind === 'ku').map((b) => b.externalId) }
}
