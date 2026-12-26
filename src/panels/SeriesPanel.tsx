import { useEffect, useMemo, useState } from 'react'
import { hasRead, type Card, type FoundBook, type Reader, type ReaderId, type RemovedBook } from '../../shared/types.ts'
import { Button, Panel, Tick } from '../bits.tsx'
import { calledHere, findSeries, onShelf, type SeriesAnswer, type SeriesBook } from '../home/series.ts'
import { addSeries, complain, toast, type BookView } from '../store.ts'
import { CardPockets } from './Cards.tsx'

const some = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`

interface Row {
  key: string
  book: SeriesBook
  have?: BookView
  /** There is nothing left to say about this one. */
  done: boolean
  /** It was here once, and was taken off. */
  off: boolean
}

/** Everyone who read a whole series can say so once, instead of scanning every book in it. */
export function SeriesPanel({ book, books, removed, readers, cards, me, onClose }: { book: BookView; books: BookView[]; removed: RemovedBook[]; readers: Reader[]; cards: Card[]; me: ReaderId | null; onClose: () => void }) {
  const [answer, setAnswer] = useState<SeriesAnswer | null>(null)
  const [problem, setProblem] = useState('')
  const [tries, setTries] = useState(0)
  const [at, setAt] = useState(0)
  const [more, setMore] = useState(false)
  const [called, setCalled] = useState(book.series ?? '')
  const [readBy, setReadBy] = useState<ReaderId[]>(me ? [me] : [])
  const [home, setHome] = useState(book.sources.some((s) => s.kind === 'home'))
  // They probably came from the same library.
  const [cardId, setCardId] = useState<string | null>(book.lent.length === 1 ? book.lent[0].id : null)
  const card = cards.some((c) => c.id === cardId) ? cardId : null
  const [picked, setPicked] = useState<Record<string, boolean>>({})

  // The series is looked up once. Filling in this book's own details afterwards doesn't make it a different one.
  const [member] = useState({ title: book.title, authors: book.authors, series: book.series })
  useEffect(() => {
    let stale = false
    setProblem('')
    findSeries(member).then(
      (a) => !stale && setAnswer(a),
      (e: Error) => !stale && setProblem(e.message),
    )
    return () => {
      stale = true
    }
  }, [member, tries])

  const series = answer?.series[at]
  // The name it already goes by on this shelf keeps the books together.
  const here = useMemo(() => (series ? calledHere(series, answer!.series, books) : ''), [answer, series, books])
  const name = here || called.trim()

  const [rows, extras] = useMemo(() => {
    const lay = (list: SeriesBook[], of: string): Row[] => {
      const ids = onShelf(list, of, books)
      const gone = onShelf(list, of, removed)
      return list.map((b, i) => {
        const have = books.find((x) => x.id === ids[i])
        return { key: of + i, book: b, have, done: !!have && readBy.every((r) => hasRead(have.by[r])), off: !have && !!gone[i] }
      })
    }
    const main = series ? lay(series.books, series.name) : []
    const ids = new Set(main.map((r) => r.have?.id))
    const inIt = onShelf(answer?.others ?? [], null, main.map((r, i) => ({ ...r.book, id: String(i), isbn: null, series: null, seriesNo: null })))
    const rest = (answer?.others ?? []).filter((_, i) => inIt[i] === null).map((b) => ({ ...b, main: false }))
    return [main, lay(rest, '').filter((r) => !r.have || (!ids.has(r.have.id) && r.have.id !== book.id))]
  }, [answer, series, books, removed, readBy, book.id])

  /** Someone who has read the second to the fourth has read the first, but maybe not the fifth. */
  const upTo = useMemo(() => {
    const read = rows.filter((r) => r.have && readBy.some((id) => hasRead(r.have!.by[id]))).map((r) => Number(r.book.seriesNo)).filter((n) => n > 0)
    return read.length > 1 ? Math.max(...read) : Infinity
  }, [rows, readBy])
  const later = (r: Row) => Number(r.book.seriesNo) > upTo
  const isOn = (r: Row) => !r.done && (picked[r.key] ?? (r.book.main && !r.off && !later(r)))
  const shown = series && !more ? rows : [...rows, ...extras]
  const chosen = shown.filter(isOn)
  const add = chosen.filter((r) => !r.have)
  const mark = chosen.filter((r) => r.have)
  const setAll = (on: boolean) => setPicked((p) => ({ ...p, ...Object.fromEntries(rows.map((r) => [r.key, on])) }))

  const run = () => {
    try {
      const { added, undo } = addSeries({
        name, home, readBy, card,
        add: add.map(({ book: { main: _, ...b } }): FoundBook => b),
        have: [
          ...shown.flatMap((r) => (r.have && (series || isOn(r)) ? [{ id: r.have.id, seriesNo: r.book.seriesNo ?? null, mark: isOn(r) }] : [])),
          ...(rows.some((r) => r.have?.id === book.id) ? [] : [{ id: book.id, seriesNo: null, mark: false }]),
        ],
      })
      toast({
        title: added ? `${some(added)} joined the shelf` : `${some(mark.length)} marked as read`,
        text: name || undefined,
        action: { label: 'Undo', run: undo },
      })
      onClose()
    } catch (e) {
      complain(e)
    }
  }

  const list = (of: Row[], label: string) => (
    <ul className={of.some((r) => r.book.seriesNo) ? 'series-list' : 'series-list plain'} aria-label={label}>
      {of.map((r) => {
        const { title, seriesNo, year, main } = r.book
        const about = r.have
          ? readBy.length && r.done ? 'Read' : 'On your shelf'
          : r.off ? 'You took it off'
          : !series || main || !rows.includes(r) ? year
          : !year ? 'No date yet' : year > new Date().getFullYear() ? `Out in ${year}` : `${year}, extra`
        const inside = (
          <>
            <span className="no">{seriesNo}</span>
            <span>{r.have?.title ?? title}</span>
            <span className="soft">{about}</span>
          </>
        )
        return (
          <li key={r.key}>
            {r.done ? <div className="have">{inside}</div> : (
              <label>
                <input type="checkbox" checked={isOn(r)} onChange={(e) => setPicked({ ...picked, [r.key]: e.target.checked })} />
                {inside}
              </label>
            )}
          </li>
        )
      })}
    </ul>
  )

  return (
    <Panel title={series ? name : 'The whole series'} onClose={onClose} className="series-panel">
      {problem ? (
        <>
          <p>{problem}</p>
          <Button onClick={() => setTries(tries + 1)}>Try again</Button>
        </>
      ) : !answer ? (
        <p className="soft" role="status">Finding out which books belong together…</p>
      ) : (
        <>
          {answer.series.length > 1 && (
            <label className="choice">
              <span>Which series?</span>
              <select value={at} onChange={(e) => setAt(Number(e.target.value))}>
                {answer.series.map((s, i) => <option key={i} value={i}>{s.name} ({some(s.books.length)})</option>)}
              </select>
            </label>
          )}
          {!series && (
            <>
              <p>
                {extras.length
                  ? `Nobody has written down which series this is. These are other books by ${book.authors.split(',')[0]}. Tick the ones you’ve read.`
                  : 'Nobody has written down which series this is, or what else its author wrote. You can add the others by name, with Add.'}
              </p>
              {extras.length > 0 && (
                <label className="field"><span>Name of the series, if it has one</span><input value={called} maxLength={200} onChange={(e) => setCalled(e.target.value)} /></label>
              )}
            </>
          )}
          {shown.length > 0 && (
            <>
              <div className="series-who">
                {readers.map((r) => (
                  <Tick key={r.id} checked={readBy.includes(r.id)} onChange={(v) => setReadBy(v ? [...readBy, r.id] : readBy.filter((x) => x !== r.id))}>
                    {r.name} has read them
                  </Tick>
                ))}
                <Tick checked={home} onChange={setHome}>We have them at home</Tick>
              </div>
              <CardPockets
                cards={cards} chosen={card ? [card] : []} label="Borrowed them? Pick the library card" first="Borrowed them? Add a library card"
                onPick={(id, yes) => {
                  setCardId(yes ? id : null)
                  if (yes) setHome(false)
                }}
              />
            </>
          )}
          {series && (
            <>
              {rows.some((r) => later(r) && !r.done) && <p className="soft">Book {upTo} is the last one read so far, so the later ones aren’t ticked.</p>}
              {list(rows, name)}
              <div className="preview-tools">
                {rows.some((r) => !r.done) && (
                  <button type="button" className="link" onClick={() => setAll(!rows.some(isOn))}>{rows.some(isOn) ? 'Choose none' : 'Choose all'}</button>
                )}
                {extras.length > 0 && !more && <button type="button" className="link" onClick={() => setMore(true)}>Is one missing?</button>}
              </div>
            </>
          )}
          {(more || !series) && extras.length > 0 && (
            <>
              {series && <h3>Other books by {book.authors.split(',')[0]}</h3>}
              {list(extras, 'Other books by the same author')}
            </>
          )}
          <div className="row">
            {shown.length > 0 && (
              <Button kind="main" disabled={!chosen.length} onClick={run}>
                {!chosen.length ? (rows.length && rows.every((r) => r.done || !r.book.main) ? 'You have them all' : 'None chosen')
                  : add.length ? `Add ${some(add.length)}${mark.length ? `, mark ${mark.length} as read` : ''}` : `Mark ${some(mark.length)} as read`}
              </Button>
            )}
            <Button kind="quiet" onClick={onClose}>{shown.length ? 'Not now' : 'Close'}</Button>
          </div>
        </>
      )}
    </Panel>
  )
}
