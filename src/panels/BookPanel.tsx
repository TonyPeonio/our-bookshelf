import { useEffect, useRef, useState } from 'react'
import { COUNTRIES, countryName } from '../../shared/countries.ts'
import { parseDay, sayDay } from '../../shared/dates.ts'
import { GENRES } from '../../shared/genre.ts'
import { toIsbn13 } from '../../shared/isbn.ts'
import { hasRead, sayTimes, SOURCE_WORDS, STATUS_WORDS, timesRead, type Card, type Reader, type ReadingFields, type Status } from '../../shared/types.ts'
import { Button, Charm, HeartsInput, Panel, RibbonMark, Tick } from '../bits.tsx'
import { Cover } from '../shelf/Cover.tsx'
import { clothFor, CLOTHS } from '../shelf/palette.ts'
import { dressSeries, editBook, getLibrary, removeBook, saveReading, setBorrowed, setGenre, setHome, toast, type BookView } from '../store.ts'
import { CardPockets } from './Cards.tsx'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const BLANK: ReadingFields = { status: 'want', startedOn: null, finishedOn: null, rating: null, note: null, times: null }

function DayInput({ label, value, onSave }: { label: string; value: string | null; onSave: (v: string | null) => void }) {
  const [text, setText] = useState(sayDay(value))
  const [bad, setBad] = useState(false)
  useEffect(() => setText(sayDay(value)), [value])
  const save = () => {
    if (!text.trim()) return value !== null && onSave(null)
    const day = parseDay(text.trim())
    setBad(!day)
    if (!day) return
    setText(sayDay(day))
    if (day !== value) onSave(day)
  }
  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={text} placeholder="18 March 2026, or just 2026" aria-invalid={bad}
        onChange={(e) => setText(e.target.value)} onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {bad && <em className="field-help">Try a date like 18 March 2026.</em>}
    </label>
  )
}

function ReaderPage({ book, reader, me }: { book: BookView; reader: Reader; me: boolean }) {
  const mine = book.by[reader.id]
  const [note, setNote] = useState(mine?.note ?? '')
  useEffect(() => setNote(mine?.note ?? ''), [mine?.note])
  const fields: ReadingFields = mine
    ? { status: mine.status, startedOn: mine.startedOn, finishedOn: mine.finishedOn, rating: mine.rating, note: mine.note, times: mine.times }
    : BLANK
  const times = timesRead(mine)
  /** How it was before "Read" was tapped away, for a change of mind. */
  const before = useRef<ReadingFields | null>(null)
  const save = (edit: Partial<ReadingFields>) => saveReading(book.id, reader.id, { ...fields, ...edit })

  const choose = (status: Status) => {
    if (mine?.status === status) {
      void saveReading(book.id, reader.id, null)
      // Taking the mark away takes the hearts and notes too, so make it easy to change your mind.
      if (mine.rating || mine.note || mine.finishedOn) {
        toast({ title: 'Mark taken away', text: book.title, action: { label: 'Put it back', run: () => void saveReading(book.id, reader.id, fields) } })
      }
      return
    }
    if (status === 'read' && before.current) {
      void save(before.current)
      before.current = null
      return
    }
    if (mine?.status === 'read') before.current = fields
    // Picking a book up again doesn't undo the times before, and finishing it makes one more.
    const edit: Partial<ReadingFields> = { status, times: status === 'read' ? (times ? times + 1 : null) : times || null }
    if (status === 'reading' && (times || !fields.startedOn)) edit.startedOn = today()
    if (status === 'read' && mine?.status === 'reading' && (times || !fields.finishedOn)) edit.finishedOn = today()
    void save(edit)
    if (status === 'read') toast({ title: `${reader.name} finished a book`, text: book.title, charm: reader.charm })
  }

  return (
    <section className="reader-page">
      <h3>
        <Charm name={reader.charm} />
        {reader.name}
        {me && <small>you</small>}
        {hasRead(mine) && <RibbonMark reader={reader} />}
      </h3>
      <div className="status" role="group" aria-label={`${reader.name} and this book`}>
        {(Object.keys(STATUS_WORDS) as Status[]).map((s) => (
          <button key={s} type="button" aria-pressed={mine?.status === s} onClick={() => choose(s)}>{STATUS_WORDS[s]}</button>
        ))}
      </div>
      {mine && mine.status !== 'read' && times > 0 && <p className="soft small before">Read {sayTimes(times)} before</p>}
      {mine && mine.status !== 'want' && (
        <div className="reader-more">
          {mine.status === 'read' && (
            <div className="how-often" role="group" aria-label={`How often ${reader.name} has read it`}>
              <span role="status">Read {sayTimes(times)}</span>
              <button type="button" aria-label="Once less" disabled={times < 2} onClick={() => void save({ times: times > 2 ? times - 1 : null })}>−</button>
              <button type="button" aria-label="Once more" disabled={times > 998} onClick={() => void save({ times: times + 1 })}>+</button>
            </div>
          )}
          {mine.status !== 'reading' && <HeartsInput value={mine.rating} onChange={(rating) => void save({ rating })} label={`${reader.name}'s hearts`} />}
          {mine.status === 'read'
            ? <DayInput label="Finished" value={mine.finishedOn} onSave={(finishedOn) => void save({ finishedOn })} />
            : <DayInput label="Started" value={mine.startedOn} onSave={(startedOn) => void save({ startedOn })} />}
          <label className="field">
            <span>Notes</span>
            <textarea
              rows={2} value={note} maxLength={4000} placeholder="A favourite line, who to lend it to…"
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note.trim() !== (mine.note ?? '') && void save({ note: note.trim() || null })}
            />
          </label>
        </div>
      )}
    </section>
  )
}

const byName = [...COUNTRIES].sort((a, b) => countryName(a).localeCompare(countryName(b)))

const OWN = '\n'
/** The genres on our list, and the ones that the two of you came up with. */
function GenreField({ value, onChange }: { value: string; onChange: (genre: string) => void }) {
  const [writing, setWriting] = useState(false)
  const [ours] = useState(() => {
    const listed = new Set(Object.values(GENRES).flat())
    return [...new Set([value, ...(getLibrary()?.books ?? []).map((b) => b.genre ?? '')])].filter((g) => g && !listed.has(g)).sort((a, b) => a.localeCompare(b))
  })
  if (writing) {
    return (
      <div className="field">
        <label className="field"><span>Genre</span><input value={value} maxLength={60} autoFocus onChange={(e) => onChange(e.target.value)} /></label>
        <button type="button" className="link small" onClick={() => setWriting(false)}>Choose from the list</button>
      </div>
    )
  }
  const options = (list: string[]) => list.map((g) => <option key={g} value={g}>{g}</option>)
  const known = !value || ours.includes(value) || Object.values(GENRES).flat().includes(value)
  return (
    <label className="field">
      <span>Genre</span>
      <select
        value={value}
        onChange={(e) => {
          if (e.target.value !== OWN) return onChange(e.target.value)
          onChange('')
          setWriting(true)
        }}
      >
        <option value="">Not known</option>
        {!known && options([value])}
        {ours.length > 0 && <optgroup label="Your own">{options(ours)}</optgroup>}
        {Object.entries(GENRES).map(([name, list]) => <optgroup key={name} label={name}>{options(list)}</optgroup>)}
        <option value={OWN}>Something else…</option>
      </select>
    </label>
  )
}

function EditForm({ book, onDone }: { book: BookView; onDone: () => void }) {
  const [f, setF] = useState({
    title: book.title, authors: book.authors, series: book.series ?? '', seriesNo: book.seriesNo ?? '', genre: book.genre ?? '',
    pages: book.pages ? String(book.pages) : '', year: book.year ? String(book.year) : '', country: book.country ?? '', isbn: book.isbn ?? '', coverUrl: book.coverUrl ?? '',
  })
  const input = (key: keyof typeof f, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="field">
      <span>{label}</span>
      <input value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...extra} />
    </label>
  )
  const [allOfThem, setAllOfThem] = useState(true)
  const genre = f.genre.trim()
  const newGenre = !!genre && genre !== book.genre
  const badIsbn = f.isbn.trim() !== '' && !toIsbn13(f.isbn)
  return (
    <form
      className="edit"
      onSubmit={(e) => {
        e.preventDefault()
        const isbn = toIsbn13(f.isbn)
        const coverUrl = f.coverUrl.trim() || null
        const ok = editBook(book.id, {
          title: f.title.trim(), authors: f.authors.trim(),
          // Taking the series or its number out is an answer too, so it isn't looked up again.
          seriesNo: f.seriesNo.trim() || (book.seriesNo === null ? null : ''),
          series: f.series.trim() || (book.series === null ? null : ''),
          genre: genre || (book.genre === null ? null : ''), pages: parseInt(f.pages, 10) || null, year: parseInt(f.year, 10) || null, country: f.country || null, isbn, coverUrl,
          // A new cover gets to choose the spine colour again.
          ...(coverUrl !== book.coverUrl ? { spine: null } : {}),
        })
        if (!ok) return
        if (book.set && newGenre && allOfThem) setGenre(book.set.ids, genre)
        onDone()
      }}
    >
      {input('title', 'Title', { required: true, maxLength: 400 })}
      {input('authors', 'Author', { maxLength: 300 })}
      <div className="pair">
        {input('series', 'Series')}
        {input('seriesNo', 'Number')}
      </div>
      <div className="pair">
        <GenreField value={f.genre} onChange={(genre) => setF({ ...f, genre })} />
        {input('pages', 'Pages', { inputMode: 'numeric' })}
      </div>
      {book.set && newGenre && <Tick checked={allOfThem} onChange={setAllOfThem}>The same for all {book.set.ids.length} books in the series</Tick>}
      <div className="pair">
        <label className="field">
          <span>Author’s country</span>
          <select value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>
            <option value="">Not known</option>
            {byName.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}
          </select>
        </label>
        {input('year', 'First published', { inputMode: 'numeric' })}
      </div>
      {input('isbn', 'ISBN', { inputMode: 'numeric', 'aria-invalid': badIsbn })}
      {input('coverUrl', 'Cover picture link', { type: 'url', placeholder: 'https://covers.openlibrary.org/…' })}
      <fieldset className="cloths">
        <legend>{book.set ? `Spine colour of all ${book.set.ids.length} books in the series` : 'Spine colour'}</legend>
        {Object.entries(CLOTHS).map(([name, c]) => (
          <button
            key={name} type="button" aria-label={name} title={name} aria-pressed={clothFor(book) === name}
            style={{ background: c.cloth }} onClick={() => void (book.set ? dressSeries(book.set, name) : editBook(book.id, { spine: name }))}
          />
        ))}
      </fieldset>
      <div className="row">
        <Button kind="main" type="submit" disabled={!f.title.trim() || badIsbn}>Save changes</Button>
        <Button kind="quiet" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

export function BookPanel({ book, readers, cards, me, onSeries, onClose }: { book: BookView; readers: Reader[]; cards: Card[]; me: number | null; onSeries: (id: string) => void; onClose: () => void }) {
  const [editing, setEditing] = useState(false)
  const home = book.sources.some((s) => s.kind === 'home')
  // Two logs can both mention a book. Say each different thing once.
  const others = book.sources.filter(
    (s, i, all) => s.kind !== 'home' && all.findIndex((o) => o.kind === s.kind && o.format === s.format && o.current === s.current) === i,
  )
  const query = encodeURIComponent(`${book.title.split(':')[0]} ${book.authors.split(',')[0]}`.trim())
  // Whoever is holding the phone comes first.
  const inOrder = [...readers].sort((a, b) => Number(b.id === me) - Number(a.id === me))
  const facts = [book.genre, book.pages && `${book.pages} pages`, book.year && `first published ${book.year}`].filter(Boolean).join(' · ')

  return (
    <Panel title={book.title} onClose={onClose} className="book-panel" hideTitle>
      <div className="spread">
        <div className="leaf-left">
          {editing ? (
            <EditForm book={book} onDone={() => setEditing(false)} />
          ) : (
            <>
              <div className="book-top">
                <Cover book={book} />
                <div>
                  <p className="book-title">{book.title}</p>
                  {book.authors && <p className="book-author">{book.authors}</p>}
                  {book.series && <p className="soft">{book.series}{book.seriesNo && `, book ${book.seriesNo}`}</p>}
                  {facts && <p className="soft small">{facts}</p>}
                  {book.country && <p className="soft small">Author from {countryName(book.country)}</p>}
                  {book.loved && <p className="loved-note">You both loved this one.</p>}
                </div>
              </div>
              <div className="places">
                <h3>Where to find it</h3>
                <Tick checked={home} onChange={(v) => void setHome(book.id, v)}>There’s a copy at home</Tick>
                <ul>
                  {others.map((s) => (
                    <li key={s.kind + s.externalId}>
                      <span>
                        {SOURCE_WORDS[s.kind]}
                        <small className="soft">
                          {s.kind === 'log' ? (s.format ? `: ${s.format}` : '') : s.kind === 'goodreads' ? '' : s.dueOn && s.current ? ` until ${sayDay(s.dueOn)}` : s.kind === 'kindle' ? '' : s.current ? ', borrowed now' : ', borrowed before'}
                        </small>
                      </span>
                      {s.url && <a href={s.url} target="_blank" rel="noreferrer">Open</a>}
                    </li>
                  ))}
                </ul>
                <CardPockets
                  cards={cards} chosen={book.lent.map((c) => c.id)} label="Borrowed with" first="Add the library card you used"
                  onPick={(id, yes) => void setBorrowed(book.id, id, yes)}
                />
                <p className="look">
                  Look for it on{' '}
                  <a href={`https://www.overdrive.com/search?q=${query}`} target="_blank" rel="noreferrer">Libby’s catalogue</a>,{' '}
                  <a href={`https://www.amazon.com/s?i=digital-text&k=${query}`} target="_blank" rel="noreferrer">Kindle</a> or{' '}
                  <a href={`https://www.goodreads.com/search?q=${query}`} target="_blank" rel="noreferrer">Goodreads</a>
                </p>
              </div>
              <div className="row book-tools">
                <Button kind="quiet" onClick={() => onSeries(book.id)}>Add the whole series</Button>
                <Button kind="quiet" onClick={() => setEditing(true)}>Edit details</Button>
                <Button
                  kind="quiet"
                  onClick={() => {
                    onClose()
                    void removeBook(book)
                  }}
                >
                  Take off the shelf
                </Button>
              </div>
            </>
          )}
        </div>
        <div className="leaf-right">
          {inOrder.map((r) => <ReaderPage key={r.id} book={book} reader={r} me={r.id === me} />)}
        </div>
      </div>
    </Panel>
  )
}
