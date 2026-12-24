const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const two = (n: number) => String(n).padStart(2, '0')

function ymd(y: number, m?: number, d?: number): string | null {
  if (y < 100) y += y > 60 ? 1900 : 2000
  if (y < 1000 || y > 2200) return null
  if (!m) return String(y)
  if (m > 12) return null
  if (!d) return `${y}-${two(m)}`
  const real = new Date(Date.UTC(y, m - 1, d))
  return real.getUTCDate() === d ? `${y}-${two(m)}-${two(d)}` : null
}

/** Dates like 13/02/2024 give away that a column puts the day first. */
export const dayComesFirst = (values: unknown[]): boolean =>
  values.some((v) => typeof v === 'string' && /^\s*(1[3-9]|2\d|3[01])[/.-]\d{1,2}[/.-]\d{2,4}/.test(v))

/**
 * Turns whatever a person typed into 2024, 2024-03 or 2024-03-18.
 * yearHint fills in a missing year, for logs that keep one tab per year.
 */
export function parseDay(value: unknown, opts: { dayFirst?: boolean; yearHint?: number } = {}): string | null {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) {
    return isNaN(+value) ? null : ymd(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate())
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value) && value > 1900 && value < 2101) return String(value)
    // A date Excel forgot to dress up: days since the end of 1899.
    if (value > 20000 && value < 80000) return parseDay(new Date(Math.round((value - 25569) * 86400000)))
    return null
  }
  const s = String(value).trim().toLowerCase()
  let m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/)
  if (m) return ymd(+m[1], +m[2], m[3] ? +m[3] : undefined)
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/)
  if (m) return opts.dayFirst ? ymd(+m[3], +m[2], +m[1]) : ymd(+m[3], +m[1], +m[2])
  m = s.match(/^(\d{1,2})[/-](\d{4})$/)
  if (m) return ymd(+m[2], +m[1])
  m = s.match(/^(\d{4})$/)
  if (m) return ymd(+m[1])

  const month = MONTHS.findIndex((name) => new RegExp(`\\b${name}[a-z]*\\b`).test(s)) + 1
  if (month) {
    const year = s.match(/\b((?:19|20)\d{2})\b/)?.[1] ?? s.match(/['’](\d{2})\b/)?.[1] ?? opts.yearHint
    const date = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b(?!:)/)?.[1]
    return year ? ymd(+year, month, date ? +date : undefined) : null
  }
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})$/)
  if (m && opts.yearHint) return opts.dayFirst ? ymd(opts.yearHint, +m[2], +m[1]) : ymd(opts.yearHint, +m[1], +m[2])
  return null
}

const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "18 March 2024", "March 2024" or "2024", depending on how much we know. */
export function sayDay(day: string | null): string {
  if (!day) return ''
  const [y, m, d] = day.split('-').map(Number)
  return [d, m && NAMES[m - 1], y].filter(Boolean).join(' ')
}
