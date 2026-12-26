import { parseCsv } from './csv.ts'
import { parseDay } from './dates.ts'
import { toIsbn13 } from './isbn.ts'
import { authorKey, hash, splitSeries, titleKeys } from './match.ts'
import { volumeOf } from './titles.ts'
import type { ImportItem, ReaderId } from './types.ts'

interface LibbyEvent {
  title: string
  author: string
  isbn: string | null
  day: string | null
  at: number
  activity: string
  details: string
  coverUrl: string | null
  format: string
  library: string
  url: string | null
}

export interface LibbyLoan extends ImportItem {
  /** Borrowed and since given back, so probably finished. */
  returned: boolean
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const https = (v: unknown) => (/^https:\/\//.test(str(v)) ? str(v) : null)

function fromJson(text: string): LibbyEvent[] {
  const timeline = rec(JSON.parse(text)).timeline
  if (!Array.isArray(timeline)) throw new Error('no timeline')
  return timeline.map((raw) => {
    const e = rec(raw)
    const at = Number(e.timestamp) || 0
    return {
      title: str(rec(e.title).text) || str(e.title),
      author: str(rec(e.author).text) || str(e.author),
      isbn: toIsbn13(e.isbn),
      at,
      // The timestamp is a moment; the day it fell on is the reader's own local day.
      day: at ? localDay(new Date(at)) : null,
      activity: str(e.activity),
      details: str(e.details),
      coverUrl: https(rec(e.cover).url),
      format: str(rec(e.cover).format),
      library: (str(rec(e.library).text) || str(rec(e.library).name) || str(e.library)).trim(),
      url: https(rec(e.title).url),
    }
  })
}

function fromCsv(text: string): LibbyEvent[] {
  const [head, ...rows] = parseCsv(text)
  const at = (re: RegExp) => head.findIndex((h) => re.test(h.trim()))
  const col = {
    title: at(/^title/i), author: at(/author/i), isbn: at(/isbn/i), time: at(/timestamp|date|time/i), activity: at(/activity|event/i),
    details: at(/detail/i), cover: at(/cover/i), format: at(/format/i), library: at(/library/i),
  }
  if (col.title < 0 || col.activity < 0) throw new Error('not a timeline')
  return rows.map((r) => {
    const cell = (i: number) => (i < 0 ? '' : (r[i] ?? '').trim())
    const stamp = cell(col.time)
    const day = /^\d{12,}$/.test(stamp) ? localDay(new Date(Number(stamp))) : parseDay(stamp)
    return {
      title: cell(col.title), author: cell(col.author), isbn: toIsbn13(cell(col.isbn)), day, at: Date.parse(stamp) || Date.parse(day ?? '') || 0,
      activity: cell(col.activity), details: cell(col.details), coverUrl: https(cell(col.cover)), format: cell(col.format), library: cell(col.library), url: null,
    }
  })
}

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Reads a Libby timeline export (Data or Spreadsheet) and folds its events into one entry per book. */
export function parseLibby(text: string, reader: ReaderId, today = localDay(new Date())): LibbyLoan[] {
  let events: LibbyEvent[]
  try {
    events = text.trimStart().startsWith('{') ? fromJson(text) : fromCsv(text)
  } catch {
    throw new Error("That isn't a Libby timeline. In Libby choose Shelf, Timeline, Actions, Export Timeline.")
  }
  const groups = new Map<string, LibbyEvent[]>()
  for (const e of events) {
    if (!e.title) continue
    const audio = /audio/i.test(e.format) ? 'audio' : 'book'
    const volume = volumeOf(e.title)
    const key = `${titleKeys(e.title).full}|${authorKey(e.author)}|${audio}${volume && volume !== '1' ? '|' + volume : ''}`
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  return [...groups]
    .map(([key, list]) => {
      list.sort((a, b) => b.at - a.at)
      const last = list[0]
      const loans = list.filter((e) => /borrow|renew/i.test(e.activity))
      const backs = list.filter((e) => /return|expire/i.test(e.activity))
      const latestLoan = loans[0]
      const back = latestLoan && backs.find((e) => e.at >= latestLoan.at)
      const days = Number(latestLoan?.details.match(/(\d+)\s*day/i)?.[1])
      const dueOn = latestLoan?.at && days ? localDay(new Date(latestLoan.at + days * 86400000)) : null
      // Nothing says a loan ended if you simply let it run out, so assume the usual three weeks.
      const until = dueOn ?? (latestLoan?.at ? localDay(new Date(latestLoan.at + 21 * 86400000)) : '')
      const current = !!latestLoan && !back && until >= today
      const returned = (loans.length > 0 || backs.length > 0) && !current
      // Waiting for a book at a library isn't borrowing it there.
      const libraries = [...new Set([...loans, ...backs].map((e) => e.library).filter(Boolean))]
      const any = <K extends keyof LibbyEvent>(k: K) => list.find((e) => e[k])?.[k] ?? null
      return {
        at: last.at,
        loan: {
          ...splitSeries(last.title),
          kind: 'libby' as const,
          externalId: hash(key).toString(36),
          authors: last.author,
          isbn: any('isbn'),
          coverUrl: any('coverUrl'),
          url: any('url'),
          format: /audio/i.test(last.format) ? 'Audiobook' : 'Ebook',
          readers: [reader],
          ...(libraries.length && { libraries }),
          current,
          dueOn: current ? dueOn : null,
          returned,
          // A hold is a wish. A loan may or may not have been read, so that's left for a person to say.
          status: loans.length || backs.length ? (current ? ('reading' as const) : null) : ('want' as const),
          startedOn: loans.at(-1)?.day ?? null,
          finishedOn: null,
        },
        endedOn: back?.day ?? (returned ? until : null),
      }
    })
    .sort((a, b) => b.at - a.at)
    .map(({ loan, endedOn }) => ({ ...loan, finishedOn: loan.returned ? endedOn || null : null }))
}
