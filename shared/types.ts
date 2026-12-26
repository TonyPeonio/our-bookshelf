export type ReaderId = 1 | 2
export type Status = 'want' | 'reading' | 'read' | 'stopped'
export type SourceKind = 'home' | 'libby' | 'ku' | 'kindle' | 'log' | 'goodreads'

export interface Reader {
  id: ReaderId
  name: string
  ribbon: RibbonColour
  charm: CharmName
  /** Having read a later book in a series, they have read the ones before it. */
  earlier?: boolean
}

/** A library card, by name only. Its number is nobody else's business. */
export interface Card {
  id: string
  name: string
  /** One of the cloths in palette.ts. */
  colour: string
  /** Taken away, but kept in the file so it can be put back. */
  gone?: boolean
  /** The import that brought it along. */
  importId?: string
}

export interface Book {
  id: string
  title: string
  authors: string
  series: string | null
  seriesNo: string | null
  isbn: string | null
  pages: number | null
  year: number | null
  genre: string | null
  /** Where the author is from, as a two-letter code. */
  country: string | null
  coverUrl: string | null
  spine: string | null
  /** The colour a reader chose for the whole series. */
  seriesSpine?: string | null
  /** The library cards it was borrowed with. */
  cards?: string[] | null
  addedBy: ReaderId | null
  addedAt: number
  lookedUpAt: number | null
}

/** Taken off the shelf, and remembered so that it stays off. */
export interface RemovedBook extends Book {
  removedAt: number
}

export interface Reading {
  bookId: string
  readerId: ReaderId
  status: Status
  /** Dates keep the precision they were given: 2024, 2024-03 or 2024-03-18. */
  startedOn: string | null
  finishedOn: string | null
  /** Half hearts, 1 to 10. */
  rating: number | null
  note: string | null
  /** How many times they've read it to the end. Nothing means once, if they've read it at all. */
  times: number | null
}

export type ReadingFields = Omit<Reading, 'bookId' | 'readerId'>

export interface Source {
  kind: SourceKind
  externalId: string
  bookId: string
  url: string | null
  format: string | null
  current: boolean
  dueOn: string | null
  /** Fingerprint of the row this came from, to spot changes next time. */
  seen: string | null
}

export interface Library {
  rev: number
  name: string
  libbyUrl: string | null
  me: ReaderId | null
  readers: Reader[]
  cards: Card[]
  books: Book[]
  /** Newest first. */
  removed: RemovedBook[]
  /** Rows of a list that were left out of the last import. */
  skipped: string[]
  readings: Reading[]
  sources: Source[]
}

/** What we know about a book before it is on the shelf. */
export interface FoundBook {
  title: string
  authors: string
  series?: string | null
  seriesNo?: string | null
  isbn?: string | null
  pages?: number | null
  year?: number | null
  genre?: string | null
  country?: string | null
  coverUrl?: string | null
}

export interface ImportItem extends FoundBook {
  kind: Exclude<SourceKind, 'home'>
  externalId: string
  url?: string | null
  format?: string | null
  current?: boolean
  dueOn?: string | null
  /** Who this row is about. */
  readers: ReaderId[]
  status?: Status | null
  /** A reader said not to mark it the way the list does. */
  unmark?: boolean
  startedOn?: string | null
  finishedOn?: string | null
  rating?: number | null
  note?: string | null
  times?: number | null
  /** The libraries it was borrowed from, by name. */
  libraries?: string[]
  /** The log says there is a copy at home. */
  atHome?: boolean
}

export const RIBBONS = {
  berry: '#b4475a',
  pumpkin: '#cf7a35',
  honey: '#d9a93a',
  fern: '#5f8f4e',
  lagoon: '#3b8a8c',
  bluebell: '#5273b8',
  heather: '#8b64a8',
  rose: '#d58a9b',
} as const
export type RibbonColour = keyof typeof RIBBONS

export const CHARMS = ['leaf', 'mushroom', 'star', 'acorn', 'shell', 'flower', 'moon', 'berry'] as const
export type CharmName = (typeof CHARMS)[number]

export const STATUS_WORDS: Record<Status, string> = {
  want: 'Wants to read',
  reading: 'Reading',
  read: 'Read',
  stopped: 'Set aside',
}

/** Someone reading a book again has still read it before. */
export const timesRead = (r?: Pick<Reading, 'status' | 'times'>): number => (!r ? 0 : r.status === 'read' ? Math.max(1, r.times ?? 1) : (r.times ?? 0))
export const hasRead = (r?: Pick<Reading, 'status' | 'times'>): boolean => timesRead(r) > 0
export const sayTimes = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

export const SOURCE_WORDS: Record<SourceKind, string> = {
  home: 'At home',
  libby: 'Libby',
  ku: 'Kindle Unlimited',
  kindle: 'Kindle',
  log: 'Book log',
  goodreads: 'Goodreads',
}
