import { useMemo, useState } from 'react'
import { canGo, isGoodreads, parseGoodreads, toGoodreads, type Outgoing } from '../../shared/goodreads.ts'
import type { Cell } from '../../shared/log.ts'
import { hash } from '../../shared/match.ts'
import type { Library, ReaderId } from '../../shared/types.ts'
import { Button, Tick, useKept } from '../bits.tsx'
import { findIsbns } from '../home/isbns.ts'
import { readWorkbook } from '../logFile.ts'
import { toViews } from '../store.ts'
import { DropZone, Problem, Whose, type StepProps } from './ImportPanel.tsx'
import { Preview } from './Preview.tsx'

const GOODREADS = 'https://www.goodreads.com/review/import'
const books = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`

export function FromGoodreads({ lib, given, onBack, onDone }: StepProps & { given: Cell[][] | null }) {
  const [rows, setRows] = useState<Cell[][] | null>(given)
  const [reader, setReader] = useState<ReaderId>(lib.me ?? 1)
  const [problem, setProblem] = useState('')
  const items = useMemo(() => (rows ? parseGoodreads(rows, reader) : []), [rows, reader])

  if (rows) {
    return (
      <>
        <div className="row wrap"><Whose lib={lib} value={reader} onChange={setReader} label="Whose Goodreads is this?" /></div>
        <Preview key={reader} lib={lib} items={items} kind="goodreads" onBack={() => setRows(null)} onDone={onDone} />
      </>
    )
  }
  return (
    <div>
      <h3>Bring in from Goodreads</h3>
      <ol className="steps">
        <li>On a computer, open <a href={GOODREADS} target="_blank" rel="noreferrer">Import and export</a> on Goodreads. It’s also under <b>My Books</b>.</li>
        <li>Press <b>Export Library</b>. After a moment a link appears that says <b>Your export from</b> and the date. Click it.</li>
        <li>Drop that file here.</li>
      </ol>
      <DropZone
        accept=".csv,.xlsx"
        onFile={async (f) => {
          try {
            const [sheet] = await readWorkbook(f)
            parseGoodreads(sheet.rows, reader)
            setProblem('')
            setRows(sheet.rows)
          } catch (e) {
            setProblem((e as Error).message)
          }
        }}
      >
        <strong>Drop your Goodreads file here, or choose it</strong>
        <span className="soft">It’s read on this device and only the books are saved.</span>
      </DropZone>
      <Problem>{problem}</Problem>
      <ToGoodreads lib={lib} />
      <Button kind="quiet" onClick={onBack}>Back</Button>
    </div>
  )
}
export { isGoodreads }

interface Part {
  name: string
  about: string
  books: Outgoing[]
}
/** Goodreads asks for fewer than 500 at a time. */
const AT_ONCE = 450
const finger = ({ book, reading }: Outgoing) => hash(JSON.stringify([book.title, book.authors, reading])).toString(36)

/** Goodreads stopped letting other sites connect in 2020. It does take a file, from each reader for themselves. */
function ToGoodreads({ lib }: { lib: Library }) {
  const [reader, setReader] = useState<ReaderId>(lib.me ?? 1)
  const [sent, setSent] = useKept<Record<string, string>>('shelf-goodreads', {})
  const [onlyNew, setOnlyNew] = useState(true)
  const [left, setLeft] = useState<number | null>(null)
  const [parts, setParts] = useState<Part[] | null>(null)
  const views = useMemo(() => toViews(lib), [lib])
  const key = (o: Outgoing) => `${reader}/${o.book.id}`
  const all = useMemo(() => views.flatMap((b): Outgoing[] => {
    const reading = b.by[reader]
    // Amazon's own number is better than nothing. Loans and Kindle books have one.
    const number = b.isbn ?? b.sources.find((s) => (s.kind === 'ku' || s.kind === 'kindle') && /^B0/.test(s.externalId))?.externalId ?? null
    return reading && canGo(reading.status) ? [{ book: b, reading, number }] : []
  }), [views, reader])
  const before = all.some((o) => sent[key(o)])
  const chosen = before && onlyNew ? all.filter((o) => sent[key(o)] !== finger(o)) : all
  const who = lib.readers.find((r) => r.id === reader)!

  const make = async () => {
    setLeft(0)
    const found = await findIsbns(chosen.filter((o) => !/^97/.test(o.number ?? '')).map((o) => o.book), setLeft)
    const full = chosen.map((o) => (/^97/.test(o.number ?? '') || !found[o.book.id] ? o : { ...o, number: found[o.book.id] }))
    const [sure, rest] = [full.filter((o) => /^97/.test(o.number ?? '')), full.filter((o) => !/^97/.test(o.number ?? ''))]
    // One that Goodreads can't place could spoil the file for the others, so those go apart.
    const cut = (list: Outgoing[], name: string, about: string) =>
      Array.from({ length: Math.ceil(list.length / AT_ONCE) }, (_, i): Part => ({
        name: `goodreads-${who.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}-${name}${list.length > AT_ONCE ? `-${i + 1}` : ''}.csv`, about, books: list.slice(i * AT_ONCE, (i + 1) * AT_ONCE),
      }))
    setParts([...cut(sure, 'books', 'with an ISBN'), ...cut(rest, 'without-isbn', 'without an ISBN')])
    setLeft(null)
  }
  const keep = (part: Part) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([toGoodreads(part.books)], { type: 'text/csv;charset=utf-8' }))
    a.download = part.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    setSent({ ...sent, ...Object.fromEntries(part.books.map((o) => [key(o), finger(o)])) })
  }

  return (
    <section className="to-goodreads">
      <h3>Send to Goodreads</h3>
      <p className="soft">Goodreads doesn’t let other sites connect any more, but it does take a file. Each of you uploads your own.</p>
      {parts ? (
        <>
          <ol className="steps">
            <li>
              Save {parts.length === 1 ? 'the file' : 'the files'}:
              <ul className="files">
                {parts.map((p) => <li key={p.name}><Button onClick={() => keep(p)}>Save {books(p.books.length)} {p.about}</Button></li>)}
              </ul>
            </li>
            <li>On a computer, open <a href={GOODREADS} target="_blank" rel="noreferrer">Import and export</a> as {who.name}.</li>
            <li>Under <b>Import from a File</b>, choose {parts.length === 1 ? 'the file' : 'a file, wait until it’s done, and then do the next'}.</li>
          </ol>
          {parts.some((p) => p.about.startsWith('without')) && (
            <p className="soft">Goodreads finds books by ISBN. Nobody has written one down for {books(parts.filter((p) => p.about.startsWith('without')).reduce((n, p) => n + p.books.length, 0))}, which is common for books that are only on Kindle. Those go in a file of their own with Amazon’s number instead, and Goodreads may not know what to do with them.</p>
          )}
          <Button kind="quiet" onClick={() => setParts(null)}>Start again</Button>
        </>
      ) : (
        <>
          <div className="row wrap">
            <Whose lib={lib} value={reader} onChange={setReader} label="Whose books?" />
            {before && <Tick checked={onlyNew} onChange={setOnlyNew}>Only what’s new since the last file</Tick>}
          </div>
          <div className="row">
            <Button disabled={!chosen.length || left !== null} onClick={() => void make()}>
              {left !== null ? 'Looking up ISBNs…' : chosen.length ? `Make a file with ${books(chosen.length)}` : 'Nothing new to send'}
            </Button>
          </div>
          <p className="soft" role="status">{left ? `${books(left)} to go.` : ''}</p>
        </>
      )}
    </section>
  )
}
