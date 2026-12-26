import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { parseKindle } from '../../shared/kindle.ts'
import { parseLibby } from '../../shared/libby.ts'
import { FIELDS, inOneList, logToItems, openLog, samples, titlesIn, type Cell, type Field, type LogSheet, type Mapping } from '../../shared/log.ts'
import type { Library, ReaderId, Status } from '../../shared/types.ts'
import { Button, Choice, Panel, Tick, useKept } from '../bits.tsx'
import { kindleBookmark } from '../kindleHelper.ts'
import { canLink, linkedLog, linkLog, pickLog, readWorkbook, unlinkLog, WAY, type LinkedLog } from '../logFile.ts'
import { libbyTimeline } from '../store.ts'
import { FromGoodreads, isGoodreads } from './Goodreads.tsx'
import { Preview } from './Preview.tsx'

export type ImportFrom = 'log' | 'goodreads' | 'libby' | 'kindle'

export function ImportPanel({ lib, start, onClose }: { lib: Library; start: ImportFrom | null; onClose: () => void }) {
  const [from, setFrom] = useState<ImportFrom | null>(start)
  /** A list from Goodreads that was dropped at the wrong door. */
  const [given, setGiven] = useState<Cell[][] | null>(null)
  const title = { log: 'Book log', goodreads: 'Goodreads', libby: 'Libby', kindle: 'Kindle' }
  const back = () => {
    setGiven(null)
    setFrom(null)
  }
  return (
    <Panel title={from ? title[from] : 'Bring books in'} onClose={onClose} className="import-panel">
      {!from && (
        <ul className="doors">
          <Door title="A book log" text="An Excel file or CSV, laid out however you like. StoryGraph exports work too." onClick={() => setFrom('log')} />
          <Door title="Goodreads" text="Your shelves there, with your stars and reviews. And back again: send the books here to Goodreads." onClick={() => setFrom('goodreads')} />
          <Door title="Libby" text="Everything you’ve borrowed, from your Libby timeline." onClick={() => setFrom('libby')} />
          <Door title="Kindle and Kindle Unlimited" text="Your Kindle books, and every Kindle Unlimited loan, even returned ones. Amazon now calls it Kindle+." onClick={() => setFrom('kindle')} />
        </ul>
      )}
      {from === 'log' && (
        <FromLog
          lib={lib} onBack={back} onDone={onClose}
          onGoodreads={(rows) => {
            setGiven(rows)
            setFrom('goodreads')
          }}
        />
      )}
      {from === 'goodreads' && <FromGoodreads lib={lib} given={given} onBack={back} onDone={onClose} />}
      {from === 'libby' && <FromLibby lib={lib} onBack={back} onDone={onClose} />}
      {from === 'kindle' && <FromKindle lib={lib} onBack={back} onDone={onClose} />}
    </Panel>
  )
}

const Door = ({ title, text, onClick }: { title: string; text: string; onClick: () => void }) => (
  <li>
    <button type="button" onClick={onClick}>
      <strong>{title}</strong>
      <span>{text}</span>
    </button>
  </li>
)

export type StepProps = { lib: Library; onBack: () => void; onDone: () => void }

export const Whose = ({ lib, value, onChange, label }: { lib: Library; value: ReaderId; onChange: (r: ReaderId) => void; label: string }) => (
  <Choice
    label={label} value={String(value) as '1' | '2'} onChange={(v) => onChange(Number(v) as ReaderId)}
    options={{ 1: lib.readers[0].name, 2: lib.readers[1].name } as Record<'1' | '2', string>}
  />
)

export const Problem = ({ children }: { children: ReactNode }) => (children ? <p className="problem" role="alert">{children}</p> : null)

export function DropZone({ accept, onFile, children }: { accept: string; onFile: (f: File) => void; children: ReactNode }) {
  const [over, setOver] = useState(false)
  return (
    <label
      className={`drop${over ? ' over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f) onFile(f)
      }}
    >
      {children}
      <input
        type="file" className="sr" accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />
    </label>
  )
}

/* ---------- The book log ---------- */

function FromLog({ lib, onBack, onDone, onGoodreads }: StepProps & { onGoodreads: (rows: Cell[][]) => void }) {
  const [sheets, setSheets] = useState<LogSheet[] | null>(null)
  const [file, setFile] = useState<{ name: string; modified: number; handle: LinkedLog['handle'] } | null>(null)
  const [mapping, setMapping] = useState<Mapping>({})
  const [guess, setGuess] = useState<Mapping>({})
  const [skipSheets, setSkipSheets] = useState<string[]>([])
  const [reader, setReader] = useState<ReaderId>(lib.me ?? 1)
  const [fallback, setFallback] = useState<'read' | 'want'>('read')
  const [step, setStep] = useState<'file' | 'columns' | 'preview'>('file')
  const [problem, setProblem] = useState('')
  const [linked, setLinked] = useState<LinkedLog | null>(null)
  useEffect(() => void linkedLog().then((l) => setLinked(l ?? null)), [])

  const open = useCallback(async (f: File, handle: LinkedLog['handle'], before: LinkedLog | null) => {
    setProblem('')
    try {
      const raw = await readWorkbook(f)
      if (raw.length === 1 && isGoodreads(raw[0].rows)) return onGoodreads(raw[0].rows)
      const { lists: found, mapping: guess } = openLog(raw, lib.readers.map((r) => r.name))
      if (!found.length) throw new Error('That spreadsheet is empty.')
      const headers = Object.keys(guess)
      // Same columns as last time? Then the choices made last time still stand.
      const known = before?.way === WAY && headers.every((h) => h in before.mapping)
      setGuess(guess)
      setSheets(found)
      setFile({ name: f.name, modified: f.lastModified, handle })
      setMapping(known ? Object.fromEntries(headers.map((h) => [h, before.mapping[h]])) : guess)
      setSkipSheets(before?.skipSheets ?? [])
      if (before) {
        setReader(before.reader)
        setFallback(before.fallback === 'want' ? 'want' : 'read')
      }
      setStep(known ? 'preview' : 'columns')
    } catch (e) {
      setProblem((e as Error).message)
    }
  }, [])

  const used = useMemo(() => (sheets ?? []).filter((s) => !skipSheets.includes(s.name)), [sheets, skipSheets])
  const items = useMemo(
    () => (used.length ? logToItems(used, mapping, { readers: lib.readers, reader, fallback: fallback as Status }) : []),
    [used, mapping, lib.readers, reader, fallback],
  )
  const headers = [...new Set(used.flatMap((s) => s.headers))].filter((h) => samples(used, h).length)

  if (step === 'preview' && sheets && file) {
    return (
      <Preview
        lib={lib} items={items} kind="log" onBack={() => setStep('columns')}
        onDone={() => {
          void linkLog({ handle: file.handle, name: file.name, modified: file.modified, reader, fallback, mapping, skipSheets, way: WAY })
          onDone()
        }}
      />
    )
  }

  if (step === 'columns' && sheets) {
    // A book you've both read makes two items, but it's one book.
    const found = new Set(items.map((i) => `${i.title}\n${i.authors}`)).size
    const hasTitle = Object.values(mapping).includes('title')
    // Some logs have dozens of columns we have no use for. They stay out of the way.
    const left = headers.filter((h) => !guess[h])
    const folded = left.length > 6 && hasTitle
    const columns = (list: string[]) => (
      <table className="columns">
        <thead><tr><th>Column</th><th>For example</th><th>Means</th></tr></thead>
        <tbody>
          {list.map((h) => (
            <tr key={h}>
              <th scope="row">{h}</th>
              <td className="soft">{samples(used, h).slice(0, 2).join(' · ')}</td>
              <td>
                <select
                  aria-label={`Meaning of ${h}`} value={mapping[h] ?? ''}
                  onChange={(e) => {
                    const field = e.target.value as Field | ''
                    // Only one column of a list can be the title, and so on, so the old one lets go.
                    const next = Object.fromEntries(Object.entries(mapping).map(([k, v]) => [k, v === field && inOneList(sheets, h, k) ? '' : v])) as Mapping
                    setMapping({ ...next, [h]: field })
                  }}
                >
                  <option value="">Leave out</option>
                  {(Object.keys(FIELDS) as Field[]).map((f) => (
                    <option key={f} value={f}>{f === 'reader1' || f === 'reader2' ? `Read by ${lib.readers[f === 'reader1' ? 0 : 1].name}` : FIELDS[f]}</option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )
    return (
      <div className="columns-step">
        <p>Found {found} {found === 1 ? 'book' : 'books'} in {file?.name}. Check that each column means what we think it means.</p>
        <div className="row wrap">
          <Whose lib={lib} value={reader} onChange={setReader} label="Whose log is this?" />
          <Choice label="If a row doesn’t say" value={fallback} onChange={setFallback} options={{ read: 'it’s been read', want: 'it’s a wish' }} />
        </div>
        {sheets.length > 1 && (
          <fieldset className="sheet-picks">
            <legend>Lists to use</legend>
            {sheets.map((s) => (
              <Tick key={s.name} checked={!skipSheets.includes(s.name)} onChange={(v) => setSkipSheets(v ? skipSheets.filter((n) => n !== s.name) : [...skipSheets, s.name])}>
                {s.name} <span className="soft">({titlesIn(s, mapping)})</span>
              </Tick>
            ))}
          </fieldset>
        )}
        {columns(folded ? headers.filter((h) => guess[h]) : headers)}
        {folded && (
          <details className="more-columns">
            <summary>{left.length} more columns that we’d leave out</summary>
            {columns(left)}
          </details>
        )}
        {!hasTitle && <Problem>Choose which column has the titles.</Problem>}
        <div className="row">
          <Button kind="main" disabled={!hasTitle || !items.length} onClick={() => setStep('preview')}>Next</Button>
          <Button kind="quiet" onClick={() => setStep('file')}>Back</Button>
        </div>
      </div>
    )
  }

  return (
    <div>
      {linked && (
        <div className="linked">
          <p><strong>{linked.name}</strong> is your book log.</p>
          <div className="row">
            {linked.handle && (
              <Button
                kind="main"
                onClick={async () => {
                  try {
                    if ((await linked.handle!.requestPermission({ mode: 'read' })) !== 'granted') return
                    await open(await linked.handle!.getFile(), linked.handle, linked)
                  } catch {
                    setProblem('That file has moved. Choose it again below.')
                  }
                }}
              >
                Check it for changes
              </Button>
            )}
            <Button kind="quiet" onClick={() => void unlinkLog().then(() => setLinked(null))}>Forget it</Button>
          </div>
        </div>
      )}
      <DropZone accept=".xlsx,.csv,.tsv" onFile={(f) => void open(f, null, linked)}>
        <strong>Drop a spreadsheet here, or choose one</strong>
        <span className="soft">.xlsx or .csv. It’s read on this device and only the books are saved.</span>
      </DropZone>
      {canLink && (
        <p className="soft">
          On this computer we can{' '}
          <button
            type="button" className="link"
            onClick={async () => {
              const picked = await pickLog().catch((e: Error) => void setProblem(e.message))
              if (picked) await open(picked.file, picked.handle, linked)
            }}
          >
            connect to the file
          </button>
          , so new rows can be brought in later with one click.
        </p>
      )}
      <Problem>{problem}</Problem>
      <Button kind="quiet" onClick={onBack}>Back</Button>
    </div>
  )
}

/* ---------- Libby ---------- */

function FromLibby({ lib, onBack, onDone }: StepProps) {
  const [url, setUrl] = useState(lib.libbyUrl ?? '')
  const [text, setText] = useState<string | null>(null)
  const [fromUrl, setFromUrl] = useState(false)
  const [reader, setReader] = useState<ReaderId>(lib.me ?? 1)
  const [returnedIsRead, setReturnedIsRead] = useKept('libby-returned', true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const take = (t: string, linked: boolean) => {
    try {
      parseLibby(t, reader)
      setProblem('')
      setFromUrl(linked)
      setText(t)
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  const items = useMemo(() => {
    if (text === null) return []
    return parseLibby(text, reader).map((l) =>
      l.returned ? (returnedIsRead ? { ...l, status: 'read' as const } : { ...l, status: null, finishedOn: null }) : l,
    )
  }, [text, reader, returnedIsRead])

  if (text !== null) {
    return (
      <>
        <div className="row wrap">
          <Whose lib={lib} value={reader} onChange={setReader} label="Whose Libby is this?" />
          <Tick checked={returnedIsRead} onChange={setReturnedIsRead}>Count returned books as read</Tick>
        </div>
        <Preview key={String(returnedIsRead) + reader} lib={lib} items={items} kind="libby" extra={fromUrl ? { libbyUrl: url.trim() } : undefined} onBack={() => setText(null)} onDone={onDone} />
      </>
    )
  }
  return (
    <div>
      <ol className="steps">
        <li>In Libby, tap <b>Shelf</b>, then <b>Timeline</b>.</li>
        <li>Tap <b>Actions</b>, then <b>Export Timeline</b>.</li>
        <li>If you’re offered <b>Data</b>, choose it and paste the page’s link here. If not, choose <b>Spreadsheet</b> and drop the file below.</li>
      </ol>
      <form
        className="type-isbn"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setProblem('')
          try {
            take(await libbyTimeline(url), true)
          } catch (err) {
            setProblem((err as Error).message)
          }
          setBusy(false)
        }}
      >
        <label className="field">
          <span>Timeline link</span>
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://share.libbyapp.com/data/…" />
        </label>
        <Button kind="main" type="submit" disabled={busy || !url.trim()}>{busy ? 'Fetching…' : 'Fetch'}</Button>
      </form>
      {busy && <p className="soft" role="status">Asking Libby…</p>}
      {lib.libbyUrl && <p className="soft">To pick up newer loans, export the timeline again in Libby. The link stays the same, so then just press Fetch.</p>}
      <DropZone accept=".csv,.json" onFile={(f) => void f.text().then((t) => take(t, false))}>
        <strong>Or drop the exported file here</strong>
      </DropZone>
      <Problem>{problem}</Problem>
      <Button kind="quiet" onClick={onBack}>Back</Button>
    </div>
  )
}

/* ---------- Kindle ---------- */

function FromKindle({ lib, onBack, onDone }: StepProps) {
  const [text, setText] = useState('')
  const [parsed, setParsed] = useState<ReturnType<typeof parseKindle> | null>(null)
  const [reader, setReader] = useState<ReaderId>(lib.me ?? 1)
  const [bought, setBought] = useKept('kindle-bought', true)
  const [returnedIsRead, setReturnedIsRead] = useKept('kindle-returned', true)
  const [againIsRead, setAgainIsRead] = useKept('kindle-again', true)
  const [loanMarks, setLoanMarks] = useKept<string[]>('kindle-loans', [])
  const [problem, setProblem] = useState('')
  const bookmark = useRef<HTMLAnchorElement>(null)
  // React refuses javascript: links, rightly. This one is ours, and only ever dragged to the bookmarks bar.
  useEffect(() => bookmark.current?.setAttribute('href', kindleBookmark()), [parsed])

  const take = (t: string) => {
    setText(t)
    if (!t.trim()) return
    try {
      setParsed(parseKindle(t, reader, loanMarks))
      setProblem('')
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  const items = useMemo(
    () =>
      (parsed?.books ?? [])
        .filter((b) => b.kind === 'ku' || bought)
        .map((b) => {
          // Every loan has gone back, except the one you hold now.
          const back = againIsRead ? b.borrowed - Number(b.current) : Number(!b.current)
          return { ...b, readers: [reader], status: b.status ?? (returnedIsRead && back > 0 ? ('read' as const) : null), times: returnedIsRead && back > 1 ? back : null }
        }),
    [parsed, bought, returnedIsRead, againIsRead, reader],
  )
  const again = parsed?.books.filter((b) => b.borrowed > 1).length ?? 0

  if (parsed) {
    return (
      <>
        <div className="row wrap">
          <Whose lib={lib} value={reader} onChange={setReader} label="Whose Kindle is this?" />
          <Tick checked={bought} onChange={setBought}>Include books bought on Kindle, not just Kindle Unlimited</Tick>
          {parsed.books.some((b) => !b.current) && <Tick checked={returnedIsRead} onChange={setReturnedIsRead}>Count returned books as read</Tick>}
          {again > 0 && returnedIsRead && (
            <Tick checked={againIsRead} onChange={setAgainIsRead}>{again === 1 ? 'You borrowed one more than once.' : `You borrowed ${again} more than once.`} Count each time as another read</Tick>
          )}
          {parsed.marks.map(({ mark, count }) => (
            <Tick
              key={mark} checked={loanMarks.includes(mark)}
              onChange={(on) => {
                const next = on ? [...loanMarks, mark] : loanMarks.filter((m) => m !== mark)
                setLoanMarks(next)
                setParsed(parseKindle(text, reader, next))
              }}
            >
              {count === 1 ? 'The book' : `The ${count} books`} Amazon marks “{mark}” {count === 1 ? 'is a Kindle Unlimited loan' : 'are Kindle Unlimited loans'}
            </Tick>
          ))}
        </div>
        {parsed.old && <p className="soft">This list is from an older bookmark, which could miss that a loan had gone back. Press Back for the new one.</p>}
        {parsed.uncounted && <p className="soft">This list doesn’t say which loans you’ve had more than once. If you’d like to know, press Back for the new bookmark.</p>}
        {!parsed.books.some((b) => b.kind === 'ku') && <p className="soft">No Kindle Unlimited loans were found in this list.</p>}
        <Preview key={[bought, returnedIsRead, againIsRead, reader, ...loanMarks].join()} lib={lib} items={items} kind="ku" extra={{ kuNow: parsed.kuNow }} onBack={() => setParsed(null)} onDone={onDone} />
      </>
    )
  }
  return (
    <div>
      <p>Amazon has no official way to connect, so this uses a small bookmark that copies your own list while you’re signed in. Your Amazon password never comes near this site.</p>
      <ol className="steps">
        <li>
          On a computer, drag this to your bookmarks bar:{' '}
          <a ref={bookmark} className="btn btn-plain bookmark" draggable onClick={(e) => e.preventDefault()}>Copy my Kindle loans</a>{' '}
          If you can’t see the bar, press Ctrl+Shift+B. Delete any that you put there before.
        </li>
        <li>Open <a href="https://www.amazon.com/hz/mycd/digital-console/contentlist/booksAll/dateDsc/" target="_blank" rel="noreferrer">your Kindle books on Amazon</a> and sign in if it asks.</li>
        <li>Click the bookmark, wait for it to finish, and press <b>Copy my list</b>.</li>
        <li>Come back here and paste.</li>
      </ol>
      <div className="row">
        <Button
          kind="main"
          onClick={async () => {
            try {
              take(await navigator.clipboard.readText())
            } catch {
              setProblem('Your browser wouldn’t let us read the clipboard. Click in the box below and paste there.')
            }
          }}
        >
          Paste my list
        </Button>
        <Button kind="quiet" onClick={onBack}>Back</Button>
      </div>
      <label className="field">
        <span>Or paste it in here</span>
        <textarea rows={2} value={text} onChange={(e) => take(e.target.value)} />
      </label>
      <Problem>{problem}</Problem>
    </div>
  )
}
