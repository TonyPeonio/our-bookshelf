import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { hasRead, type ReaderId } from '../shared/types.ts'
import { Button, Charm, Choice, Icon, RibbonMark, useTopPanel } from './bits.tsx'
import { useOwnSense, useSeriesNames, useTidying } from './details.ts'
import { logNews } from './logFile.ts'
import { AddPanel } from './panels/AddPanel.tsx'
import { BookPanel } from './panels/BookPanel.tsx'
import { ChooseMe, Connect, Welcome } from './panels/Doorway.tsx'
import { ImportPanel, type ImportFrom } from './panels/ImportPanel.tsx'
import { SeriesPanel } from './panels/SeriesPanel.tsx'
import { SettingsPanel } from './panels/SettingsPanel.tsx'
import { Timeline } from './looking/Timeline.tsx'
import { WorldMap } from './looking/WorldMap.tsx'
import { applyMood, lightNow, seasonOf, type Light } from './season.ts'
import { Bookcase } from './shelf/Bookcase.tsx'
import { ARRANGE, arrangeBooks, filterBooks, SHOW, type Arrange, type Show } from './shelf/layout.ts'
import { Nook } from './shelf/Nook.tsx'
import { dropToast, toast, useStore, useViews } from './store.ts'

type Open = { name: 'add'; tab: 'scan' | 'search' } | { name: 'import'; from: ImportFrom | null } | { name: 'settings' | 'map' | 'timeline' } | null

export function App() {
  const phase = useStore((s) => s.phase)
  const readers = useStore((s) => s.lib?.readers)
  const offline = useStore((s) => s.offline)
  return (
    <>
      {phase === 'loading' && (offline ? <p className="quiet-page">{navigator.onLine ? 'The shelf can’t be reached just now, and this device hasn’t saved it yet. We’ll keep trying.' : 'You’re offline, and this device hasn’t saved the shelf yet. Come back when you have a connection.'}</p> : <p className="quiet-page">Lighting the lamp…</p>)}
      {phase === 'welcome' && <Welcome />}
      {phase === 'connect' && <Connect />}
      {phase === 'choose' && readers && <ChooseMe readers={readers} />}
      {phase === 'ready' && <Home />}
      <Toasts />
    </>
  )
}

function Home() {
  const lib = useStore((s) => s.lib)!
  const offline = useStore((s) => s.offline)
  const trouble = useStore((s) => s.trouble)
  const books = useViews()
  const [text, setText] = useState('')
  const [who, setWho] = useState<ReaderId[]>([])
  const [picked, setShow] = useState<Show>('all')
  const [arrange, setArrange] = useState<Arrange>(() => (localStorage.getItem('arrange') as Arrange) || 'newest')
  // The installed app has a "Scan a book" shortcut, which opens /?do=scan.
  const [open, setOpen] = useState<Open>(() => (new URLSearchParams(location.search).get('do') === 'scan' ? { name: 'add', tab: 'scan' } : null))
  const [bookId, setBookId] = useState<string | null>(null)
  const [seriesOf, setSeriesOf] = useState<string | null>(null)
  const [freshId, setFreshId] = useState<string | null>(null)
  const [light, setLight] = useState<Light>(lightNow())
  const shows = useMemo(() => ({ ...SHOW, ...Object.fromEntries(lib.cards.map((c) => ['card:' + c.id, c.name])) }) as Record<Show, string>, [lib.cards])
  // The card may have been taken away since.
  const show = picked in shows ? picked : 'all'
  const tidying = useTidying()
  const naming = useSeriesNames()
  useOwnSense()

  useEffect(() => {
    document.title = lib.name
  }, [lib.name])
  // Tidies away the shortcut.
  useEffect(() => {
    if (location.search) history.replaceState(null, '', location.pathname)
  }, [])
  useEffect(() => {
    const look = () => {
      applyMood()
      setLight(lightNow())
    }
    look()
    const timer = setInterval(look, 60000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    void logNews().then((log) => {
      if (log) toast({ title: `${log.name} has changed`, text: 'Bring the new rows in?', action: { label: 'Have a look', run: () => setOpen({ name: 'import', from: 'log' }) } })
    })
  }, [])

  // Typing stays quick even while a big shelf is still rearranging itself.
  const words = useDeferredValue(text)
  const groups = useMemo(() => arrangeBooks(filterBooks(books, { text: words, who, show }), arrange, lib.me), [books, words, who, show, arrange, lib.me])
  const shown = groups.reduce((n, g) => n + g.books.length, 0)
  const filtered = !!text.trim() || who.length > 0 || show !== 'all'
  const book = bookId ? books.find((b) => b.id === bookId) : undefined
  const member = seriesOf ? books.find((b) => b.id === seriesOf) : undefined
  const clear = () => {
    setText('')
    setWho([])
    setShow('all')
  }

  const surprise = () => {
    const mine = books.filter((b) => !lib.me || !b.by[lib.me] || b.by[lib.me]!.status === 'want')
    if (!mine.length) return toast({ title: 'You’ve read everything here', text: 'Time for a trip to the library.' })
    const pick = mine[Math.floor(Math.random() * mine.length)]
    clear()
    setFreshId(pick.id)
    setBookId(pick.id)
  }
  const onAdded = useCallback((id: string) => setFreshId(id), [])

  const now = new Date()
  const season = seasonOf(now)
  return (
    <>
      <header className="top">
        <div className="sign">
          <h1>{lib.name}</h1>
          <p>
            {now.toLocaleDateString('en', { weekday: 'short' })}. {now.getDate()} {season[0].toUpperCase() + season.slice(1)}
            <span className="count">{books.length} {books.length === 1 ? 'book' : 'books'}</span>
          </p>
          {books.length > 0 && (
            <nav className="ways" aria-label="Other ways to look">
              <button type="button" onClick={() => setOpen({ name: 'map' })}><Icon name="map" size={16} /> Map</button>
              <button type="button" onClick={() => setOpen({ name: 'timeline' })}><Icon name="glass" size={16} /> Timeline</button>
            </nav>
          )}
        </div>
        <nav className="actions" aria-label="Shelf">
          <Button kind="main" icon="scan" onClick={() => setOpen({ name: 'add', tab: 'scan' })}>Scan</Button>
          <Button icon="plus" onClick={() => setOpen({ name: 'add', tab: 'search' })}>Add</Button>
          <Button icon="basket" onClick={() => setOpen({ name: 'import', from: null })}>Bring in</Button>
          <Button icon="gear" onClick={() => setOpen({ name: 'settings' })}><span className="word">Settings</span></Button>
        </nav>
      </header>

      <div className="tools" role="search">
        <label className="search">
          <Icon name="search" size={18} />
          <span className="sr">Search the shelf</span>
          <input type="search" value={text} placeholder="Search the shelf" onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="key" role="group" aria-label="Show only books read by">
          {lib.readers.map((r) => {
            const n = books.filter((b) => hasRead(b.by[r.id])).length
            const on = who.includes(r.id)
            return (
              <button
                key={r.id} type="button" aria-pressed={on} title={`Show only books ${r.name} has read`}
                onClick={() => setWho(on ? who.filter((x) => x !== r.id) : [...who, r.id])}
              >
                <RibbonMark reader={r} />
                {r.name} <span>{n}</span>
              </button>
            )
          })}
        </div>
        <Choice hideLabel label="Show" value={show} options={shows} onChange={setShow} />
        <Choice
          hideLabel label="Arrange" value={arrange} options={ARRANGE}
          onChange={(v) => {
            setArrange(v)
            localStorage.setItem('arrange', v)
          }}
        />
        <button type="button" className="surprise" onClick={surprise} title="Pick a book I haven’t read">
          <Icon name="dice" size={18} /> <span>Surprise me</span>
        </button>
      </div>

      <main>
        <Bookcase
          groups={groups} readers={lib.readers} openId={bookId} freshId={freshId} onOpen={setBookId}
          nook={<Nook books={books} readers={lib.readers} light={light} onOpen={setBookId} />}
          empty={
            books.length ? (
              <>
                <p>No books like that on this shelf.</p>
                <Button onClick={clear}>Show every book</Button>
              </>
            ) : (
              <>
                <p>All this lovely empty space.</p>
                <div className="row wrap">
                  <Button kind="main" onClick={() => setOpen({ name: 'add', tab: 'scan' })}>Scan your first book</Button>
                  <Button onClick={() => setOpen({ name: 'import', from: null })}>Bring in a list</Button>
                </div>
              </>
            )
          }
        />
      </main>

      <p className="foot" role="status">
        {offline
          ? `${navigator.onLine ? 'The shelf can’t be reached just now.' : 'You’re offline.'} Anything you change is kept on this device and saved later.`
          : trouble
          ? trouble
          : filtered && shown > 0
            ? `Showing ${shown} of ${books.length}.`
            : tidying > 0
              ? `Finding covers and page counts. ${tidying} to go.`
              : naming > 0
                ? `Finding out which books are in a series. ${naming} to go.`
                : ''}
        {filtered && shown > 0 && !offline && !trouble && <button type="button" className="link" onClick={clear}>Show every book</button>}
      </p>

      {open?.name === 'map' && <WorldMap books={books} readers={lib.readers} onOpen={setBookId} onClose={() => setOpen(null)} />}
      {open?.name === 'timeline' && <Timeline books={books} readers={lib.readers} onOpen={setBookId} onClose={() => setOpen(null)} />}
      {book && <BookPanel key={book.id} book={book} readers={lib.readers} cards={lib.cards} me={lib.me} onSeries={setSeriesOf} onClose={() => setBookId(null)} />}
      {open?.name === 'add' && <AddPanel lib={lib} start={open.tab} onClose={() => setOpen(null)} onAdded={onAdded} onSeries={setSeriesOf} />}
      {open?.name === 'import' && <ImportPanel lib={lib} start={open.from} onClose={() => setOpen(null)} />}
      {open?.name === 'settings' && <SettingsPanel lib={lib} onClose={() => setOpen(null)} onGoodreads={() => setOpen({ name: 'import', from: 'goodreads' })} onLight={() => setLight(lightNow())} />}
      {member && <SeriesPanel key={'series ' + member.id} book={member} books={books} removed={lib.removed} readers={lib.readers} cards={lib.cards} me={lib.me} onClose={() => setSeriesOf(null)} />}
    </>
  )
}

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  // Inside the open dialog, or else its buttons couldn't be pressed.
  const panel = useTopPanel()
  const notices = (
    <div className="toasts" role="status" aria-live="polite" popover="manual" ref={(el) => {
      // The top layer is a stack. Re-opening puts notices above any dialog that opened since.
      // And when a dialog closes, they move out of it a moment later.
      if (!el?.isConnected) return
      if (el.matches(':popover-open')) el.hidePopover()
      if (toasts.length) el.showPopover()
    }}>
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.charm && <Charm name={t.charm} size={36} />}
          <div>
            <strong>{t.title}</strong>
            {t.text && <span>{t.text}</span>}
          </div>
          {t.action && (
            <button
              type="button" className="link"
              onClick={() => {
                t.action!.run()
                dropToast(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
  return panel ? createPortal(notices, panel) : notices
}
