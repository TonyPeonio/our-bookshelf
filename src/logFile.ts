import { countryName } from '../shared/countries.ts'
import { parseCsv } from '../shared/csv.ts'
import { sayDay } from '../shared/dates.ts'
import type { Mapping, RawSheet } from '../shared/log.ts'
import { SOURCE_WORDS, STATUS_WORDS, timesRead, type Library, type ReaderId, type Status } from '../shared/types.ts'
import { toViews } from './store.ts'

export async function readWorkbook(file: File): Promise<RawSheet[]> {
  if (/\.(csv|tsv|txt)$/i.test(file.name)) return [{ name: file.name.replace(/\.\w+$/, ''), rows: parseCsv(await file.text()) }]
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  if (magic[0] === 0xd0 && magic[1] === 0xcf) {
    throw new Error('That file is in the old .xls style, or has a password. In Excel choose Save As, then Excel Workbook (.xlsx).')
  }
  if (magic[0] !== 0x50 || magic[1] !== 0x4b) throw new Error("That doesn't look like a spreadsheet. Choose an .xlsx or .csv file.")
  const { default: readExcel } = await import('read-excel-file/browser')
  try {
    const sheets = await readExcel(file)
    return sheets.map((s) => ({ name: s.sheet, rows: s.data as RawSheet['rows'] }))
  } catch (e) {
    console.error(e)
    throw new Error("That spreadsheet couldn't be opened. Save a fresh copy as .xlsx and try again.")
  }
}

/* ---------- Remembering the log file, so it can be checked again with one click ---------- */

interface Handle {
  name: string
  getFile(): Promise<File>
  queryPermission(o: { mode: 'read' }): Promise<PermissionState>
  requestPermission(o: { mode: 'read' }): Promise<PermissionState>
}
export interface LinkedLog {
  handle: Handle | null
  name: string
  modified: number
  reader: ReaderId
  fallback: Status
  mapping: Mapping
  skipSheets: string[]
  /** Goes up when columns are read in a new way, so choices made the old way aren't used again. */
  way?: number
}
export const WAY = 2
type Picker = (o: object) => Promise<Handle[]>
const picker = (globalThis as { showOpenFilePicker?: Picker }).showOpenFilePicker
export const canLink = !!picker

export async function pickLog(): Promise<{ file: File; handle: Handle } | null> {
  try {
    const [handle] = await picker!({
      types: [{ description: 'Book log', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'], 'text/csv': ['.csv'] } }],
    })
    return { handle, file: await handle.getFile() }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return null
    throw e
  }
}

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('bookshelf', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('kept')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const req = run(open.result.transaction('kept', mode).objectStore('kept'))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    }
  })
}
export const linkedLog = () => store<LinkedLog | undefined>('readonly', (s) => s.get('log')).catch(() => undefined)
export const linkLog = (log: LinkedLog) => store('readwrite', (s) => s.put(log, 'log')).catch(() => {})
export const unlinkLog = () => store('readwrite', (s) => s.delete('log')).catch(() => {})

/** The log file if it changed since last time, without bothering anyone for permission. */
export async function logNews(): Promise<LinkedLog | null> {
  const log = await linkedLog()
  if (!log?.handle) return null
  try {
    if ((await log.handle.queryPermission({ mode: 'read' })) !== 'granted') return null
    return (await log.handle.getFile()).lastModified > log.modified ? log : null
  } catch {
    return null
  }
}

/* ---------- Taking everything with you ---------- */

export async function exportLibrary(lib: Library) {
  const { default: writeExcel } = await import('write-excel-file/browser')
  const books = toViews(lib).sort((a, b) => a.authors.localeCompare(b.authors) || a.title.localeCompare(b.title))
  type Row = (typeof books)[number]
  const text = (header: string, width: number, value: (b: Row) => string | number | null | undefined) => ({ header, width, value })
  const columns = [
    text('Title', 38, (b) => b.title),
    text('Author', 26, (b) => b.authors),
    text('Series', 24, (b) => b.series),
    text('Number in series', 10, (b) => b.seriesNo),
    text('Genre', 18, (b) => b.genre),
    text('Pages', 8, (b) => b.pages),
    text('Year published', 10, (b) => b.year),
    text("Author's country", 18, (b) => b.country && countryName(b.country)),
    // Kept as text: Excel would round the number and lose the end of it.
    text('ISBN', 16, (b) => b.isbn),
    text('Where', 24, (b) => [...new Set(b.sources.filter((s) => s.kind !== 'log' && s.kind !== 'goodreads').map((s) => SOURCE_WORDS[s.kind]))].join(', ')),
    text('Library card', 24, (b) => b.lent.map((c) => c.name).join(', ')),
    ...lib.readers.flatMap((r) => [
      text(r.name, 14, (b) => b.by[r.id] && STATUS_WORDS[b.by[r.id]!.status]),
      text(`${r.name} finished`, 18, (b) => sayDay(b.by[r.id]?.finishedOn ?? null)),
      text(`${r.name} times read`, 10, (b) => timesRead(b.by[r.id])),
      text(`${r.name} hearts`, 10, (b) => (b.by[r.id]?.rating ? b.by[r.id]!.rating! / 2 : null)),
      text(`${r.name} notes`, 40, (b) => b.by[r.id]?.note),
    ]),
  ]
  const day = new Date().toISOString().slice(0, 10)
  const rows = [columns.map((c) => ({ value: c.header, fontWeight: 'bold' as const })), ...books.map((b) => columns.map((c) => c.value(b) || null))]
  await writeExcel(rows, { columns: columns.map(({ width }) => ({ width })), sheet: 'Books', stickyRowsCount: 1 }).toFile(`bookshelf-${day}.xlsx`)
}
