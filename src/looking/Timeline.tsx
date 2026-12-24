import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { hasRead, type Reader } from '../../shared/types.ts'
import { Choice, Panel } from '../bits.tsx'
import { Peek, usePeek } from '../shelf/Peek.tsx'
import { authorsTogether } from '../shelf/together.ts'
import type { BookView } from '../store.ts'
import { Covers } from './Covers.tsx'
import { whenRead, whenWritten, type Bar, type Entry, type Whose } from './times.ts'

const LOOKS = { read: 'When we read them', written: 'When they were written' } as const
type Look = keyof typeof LOOKS

export const books = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`
export const whoseOptions = (readers: Reader[], all: string): Record<Whose, string> => ({ all, '1': `Read by ${readers[0].name}`, '2': `Read by ${readers[1].name}` })

const dayOf = (e: Entry) => (e.day.length > 7 ? `${Number(e.day.slice(8))} ${new Date(e.day + 'T12:00:00').toLocaleDateString('en', { month: 'short' })}` : null)

/** All the time there is at a glance. The list below it says the same in words, so this one is only for pointing at. */
function Strip({ bars, onPick }: { bars: Bar[]; onPick: (key: string) => void }) {
  const [peek, show] = usePeek<Bar>()
  const most = Math.max(...bars.map((b) => b.count))
  const top = bars.findLastIndex((b) => b.count === most)
  const ref = useRef<HTMLDivElement>(null)
  // The newest is on the right, and the list below begins with it.
  useLayoutEffect(() => {
    ref.current!.scrollLeft = ref.current!.scrollWidth
  }, [bars])
  return (
    <div className="strip" ref={ref} aria-hidden="true">
      <div className="strip-in">
        {bars.map((b, i) => (
          <div
            key={b.key} className={b.count ? 'bar' : 'bar none'} onClick={() => b.count && onPick(b.key)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && show(b, e.currentTarget)} onPointerLeave={() => show(null)}
          >
            <i style={{ height: `${(b.count / most) * 100}%` }}>{i === top && <b>{b.count}</b>}</i>
            {b.tick && <span>{b.tick}</span>}
          </div>
        ))}
      </div>
      {peek && <Peek box={peek.box} gap={[4, 6]}><strong>{peek.of.label}</strong><span>{peek.of.count ? books(peek.of.count) : 'No books'}</span></Peek>}
    </div>
  )
}

export function Timeline({ books: all, readers, onOpen, onClose }: { books: BookView[]; readers: Reader[]; onOpen: (id: string) => void; onClose: () => void }) {
  const [look, setLook] = useState<Look>('read')
  const [who, setWho] = useState<Whose>('all')
  const times = useMemo(() => (look === 'read' ? whenRead : whenWritten)(all, who), [all, who, look])
  const now = useMemo(() => (look === 'read' ? all.filter((b) => readers.some((r) => (who === 'all' || Number(who) === r.id) && b.by[r.id]?.status === 'reading')) : []), [all, who, look, readers])
  const list = useRef<HTMLDivElement>(null)
  const jump = useCallback((key: string) => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    list.current?.querySelector(`[data-row="${key}"]`)?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
  }, [])
  const { chapters, bars, undated, count } = times
  const most = Math.max(0, ...bars.map((b) => b.count))
  const busiest = bars.filter((b) => b.count === most)
  const readBy = (b: BookView) => readers.filter((r) => hasRead(b.by[r.id])).map((r) => r.id)

  return (
    <Panel title="Our books through time" onClose={onClose} className="wide-panel">
      <div className="look-tools">
        <div className="tabs" role="group" aria-label="Which time">
          {(Object.keys(LOOKS) as Look[]).map((k) => (
            <button key={k} type="button" aria-pressed={look === k} onClick={() => setLook(k)}>{LOOKS[k]}</button>
          ))}
        </div>
        <Choice hideLabel label="Whose books" value={who} options={whoseOptions(readers, look === 'read' ? 'Read by either of us' : 'Every book')} onChange={setWho} />
      </div>

      {count > 0 && (
        <p className="look-sum">
          {look === 'read'
            ? `${books(count)} finished since ${bars[0]?.label ?? chapters.at(-1)!.label}.${most < 2 ? '' : busiest.length === 1 ? ` ${busiest[0].label} was the busiest month, with ${most}.` : ` The most in one month was ${most}.`}`
            : `The oldest is from ${chapters.at(-1)!.rows.at(-1)!.entries.at(-1)!.book.year}, the newest from ${chapters[0].rows[0].entries[0].book.year}.`}
        </p>
      )}
      {bars.length > 1 && <Strip key={look + who} bars={bars} onPick={jump} />}

      <div className="times" ref={list}>
        {now.length > 0 && (
          <section>
            <h3>Reading now</h3>
            <div className="time-row"><h4>So far</h4><Covers list={now.map((book) => ({ book, by: [] }))} readers={readers} onOpen={onOpen} /></div>
          </section>
        )}
        {chapters.map((c) => (
          <section key={c.key}>
            <h3>{c.label} <small>{books(c.count)}</small></h3>
            {c.rows.map((row) => (
              <div key={row.key} className="time-row" data-row={row.key}>
                <h4>{row.label}</h4>
                <Covers list={row.entries.map((e) => ({ book: e.book, by: e.by, note: look === 'read' ? dayOf(e) : e.book.year }))} readers={readers} onOpen={onOpen} />
              </div>
            ))}
          </section>
        ))}
        {undated.length > 0 && (
          <section>
            <h3>{look === 'read' ? 'Some day' : 'Who knows when'} <small>{books(undated.length)} without a {look === 'read' ? 'date' : 'year'}</small></h3>
            <div className="time-row"><h4 aria-hidden="true">?</h4><Covers list={authorsTogether(undated).map((book) => ({ book, by: readBy(book) }))} readers={readers} onOpen={onOpen} /></div>
          </section>
        )}
        {!count && !undated.length && !now.length && <p className="soft">Nothing here yet. Books turn up as soon as {look === 'read' ? 'one of you finishes one' : 'there are some on the shelf'}.</p>}
      </div>
    </Panel>
  )
}
