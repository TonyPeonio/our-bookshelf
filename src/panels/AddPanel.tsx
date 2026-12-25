import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toIsbn13 } from '../../shared/isbn.ts'
import { ShelfIndex } from '../../shared/match.ts'
import type { FoundBook, Library, ReaderId } from '../../shared/types.ts'
import { Button, Panel, Tick } from '../bits.tsx'
import { coverSrc } from '../home/covers.ts'
import { lookupIsbn, searchBooks } from '../home/lookup.ts'
import { addBook as shelve, save } from '../store.ts'
import { CardPockets } from './Cards.tsx'
import { Scanner, tap, TypeIsbn } from './Scanner.tsx'

interface Added {
  key: number
  state: 'looking' | 'added' | 'already' | 'unknown' | 'failed'
  title: string
  isbn?: string
  id?: string
  why?: string
}

const remember = <T,>(key: string, start: T) => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? start
  } catch {
    return start
  }
}

export function AddPanel({ lib, start, onClose, onAdded, onSeries }: { lib: Library; start: 'scan' | 'search'; onClose: () => void; onAdded: (id: string) => void; onSeries: (id: string) => void }) {
  const [tab, setTab] = useState(start)
  const [home, setHome] = useState(() => remember('add-home', true))
  const [readBy, setReadBy] = useState<ReaderId[]>(() => remember('add-read', []))
  const [cardId, setCardId] = useState<string | null>(() => remember('add-card', null))
  // A borrowed book goes back, so it isn't at home unless you say that you have one too.
  const [homeToo, setHomeToo] = useState(false)
  const card = lib.cards.some((c) => c.id === cardId) ? cardId : null
  const atHome = card ? homeToo : home
  const [stamps, setStamps] = useState(0)
  const [list, setList] = useState<Added[]>([])
  const [typing, setTyping] = useState<{ title: string; isbn: string } | null>(null)
  const nextKey = useRef(0)
  useEffect(() => localStorage.setItem('add-home', JSON.stringify(home)), [home])
  useEffect(() => localStorage.setItem('add-read', JSON.stringify(readBy)), [readBy])
  useEffect(() => localStorage.setItem('add-card', JSON.stringify(card)), [card])

  const options = useRef({ atHome, readBy, card })
  options.current = { atHome, readBy, card }

  const put = useCallback(
    (book: FoundBook) => {
      const { id, already } = shelve(book, options.current.atHome, options.current.readBy, options.current.card)
      onAdded(id)
      if (options.current.card) setStamps((n) => n + 1)
      return { title: book.title, id, state: already ? ('already' as const) : ('added' as const) }
    },
    [onAdded],
  )
  const addBook = useCallback(
    (book: FoundBook) => {
      const done = put(book)
      setList((l) => [{ key: nextKey.current++, ...done }, ...l])
    },
    [put],
  )
  const addIsbn = useCallback(
    async (isbn: string) => {
      const key = nextKey.current++
      setList((l) => [{ key, state: 'looking', title: isbn, isbn }, ...l])
      try {
        const book = await lookupIsbn(isbn)
        if (!book) tap(false)
        const done = book ? put(book) : { state: 'unknown' as const }
        setList((l) => l.map((a) => (a.key === key ? { ...a, ...done } : a)))
      } catch (e) {
        tap(false)
        setList((l) => l.map((a) => (a.key === key ? { ...a, state: 'failed', why: (e as Error).message } : a)))
      }
    },
    [put],
  )
  const undo = (a: Added) => {
    setList((l) => l.filter((x) => x.key !== a.key))
    if (a.id) save({ do: 'remove', id: a.id, at: Date.now() })
  }

  return (
    <Panel title="Add books" onClose={onClose} className="add-panel">
      <div className="tabs" role="group" aria-label="How to add">
        <button type="button" aria-pressed={tab === 'scan'} onClick={() => setTab('scan')}>Scan barcodes</button>
        <button type="button" aria-pressed={tab === 'search'} onClick={() => setTab('search')}>Search by name</button>
      </div>
      <div className="add-options">
        <Tick checked={atHome} onChange={card ? setHomeToo : setHome}>We have it at home</Tick>
        {lib.readers.map((r) => (
          <Tick key={r.id} checked={readBy.includes(r.id)} onChange={(v) => setReadBy(v ? [...readBy, r.id] : readBy.filter((x) => x !== r.id))}>
            {r.name} has read it
          </Tick>
        ))}
      </div>
      <CardPockets
        cards={lib.cards} chosen={card ? [card] : []} stamps={stamps} label="Borrowed it? Pick the library card" first="Borrowed it? Add a library card"
        onPick={(id, yes) => {
          setHomeToo(false)
          setCardId(yes ? id : null)
        }}
      />
      {typing ? (
        <ByHand
          start={typing}
          onCancel={() => setTyping(null)}
          onAdd={(book) => {
            setTyping(null)
            setList((l) => l.filter((a) => !(a.state === 'unknown' && a.isbn === typing.isbn)))
            addBook(book)
          }}
        />
      ) : tab === 'scan' ? (
        <>
          <Scanner onIsbn={addIsbn} />
          <TypeIsbn onIsbn={addIsbn} />
        </>
      ) : (
        <Search lib={lib} onAdd={addBook} onByHand={(title) => setTyping({ title, isbn: '' })} />
      )}
      {list.length > 0 && (
        <ul className="added" aria-live="polite">
          {list.map((a) => (
            <li key={a.key} className={a.state}>
              <span className="added-title">{a.title}</span>
              {a.state === 'looking' && <span className="soft">Looking it up…</span>}
              {a.state === 'added' && (
                <>
                  <span className="good">On the shelf</span>
                  <button type="button" className="link" onClick={() => undo(a)}>Undo</button>
                </>
              )}
              {a.state === 'already' && <span className="soft">You already have this one</span>}
              {a.id && <button type="button" className="link" aria-label={`Whole series of ${a.title}`} onClick={() => onSeries(a.id!)}>Whole series</button>}
              {a.state === 'unknown' && (
                <button type="button" className="link" onClick={() => setTyping({ title: '', isbn: a.isbn! })}>Not known yet. Type its title</button>
              )}
              {a.state === 'failed' && (
                <>
                  <span className="soft">{a.why}</span>
                  <button
                    type="button" className="link"
                    onClick={() => {
                      setList((l) => l.filter((x) => x.key !== a.key))
                      void addIsbn(a.isbn!)
                    }}
                  >
                    Try again
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function Search({ lib, onAdd, onByHand }: { lib: Library; onAdd: (b: FoundBook) => void; onByHand: (title: string) => void }) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<{ q: string; books: FoundBook[] } | null>(null)
  const [error, setError] = useState('')
  const index = useMemo(() => new ShelfIndex(lib.books), [lib.books])
  const q = text.trim()

  useEffect(() => {
    setError('')
    if (q.length < 2) return setFound(null)
    let stale = false
    const timer = setTimeout(async () => {
      try {
        const books = await searchBooks(q)
        if (!stale) setFound({ q, books })
      } catch (e) {
        if (!stale) setError((e as Error).message)
      }
    }, 450)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [q])

  return (
    <div className="find">
      <label className="field">
        <span>Title, author or ISBN</span>
        <input type="search" data-first autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="The Secret Garden" />
      </label>
      {error && <p className="hint">{error}</p>}
      {q.length >= 2 && !error && found?.q !== q && <p className="hint" role="status">Looking along the shelves…</p>}
      {found?.q === q && (
        <ul className="results">
          {found.books.map((b, i) => {
            const have = index.find(b)
            return (
              <li key={i}>
                <span className="result-cover">
                  {b.coverUrl && <img src={coverSrc(b.coverUrl, 'M')!} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} />}
                </span>
                <span className="result-text">
                  <strong>{b.title}</strong>
                  <span className="soft">{[b.authors, b.year].filter(Boolean).join(', ')}</span>
                </span>
                {have ? <span className="soft">On your shelf</span> : <Button onClick={() => onAdd(b)} aria-label={`Add ${b.title}`}>Add</Button>}
              </li>
            )
          })}
          <li className="by-hand">
            <span className="soft">{found.books.length ? 'Not the right one?' : 'No luck finding that one.'}</span>
            <button type="button" className="link" onClick={() => onByHand(q)}>Add it by hand</button>
          </li>
        </ul>
      )}
    </div>
  )
}

function ByHand({ start, onAdd, onCancel }: { start: { title: string; isbn: string }; onAdd: (b: FoundBook) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(start.title)
  const [authors, setAuthors] = useState('')
  const [pages, setPages] = useState('')
  return (
    <form
      className="by-hand-form"
      onSubmit={(e) => {
        e.preventDefault()
        onAdd({ title: title.trim(), authors: authors.trim(), pages: parseInt(pages, 10) || null, isbn: toIsbn13(start.isbn) })
      }}
    >
      {start.isbn && <p className="hint">Adding ISBN {start.isbn}</p>}
      <label className="field"><span>Title</span><input autoFocus required maxLength={400} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field"><span>Author</span><input maxLength={300} value={authors} onChange={(e) => setAuthors(e.target.value)} /></label>
      <label className="field"><span>Pages, if you know</span><input inputMode="numeric" value={pages} onChange={(e) => setPages(e.target.value)} /></label>
      <div className="row">
        <Button kind="main" type="submit" disabled={!title.trim()}>Add to the shelf</Button>
        <Button kind="quiet" onClick={onCancel}>Back</Button>
      </div>
    </form>
  )
}
