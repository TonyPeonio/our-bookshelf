import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react'
import { countryName } from '../../shared/countries.ts'
import { hasRead, type Reader } from '../../shared/types.ts'
import { Choice, Panel, RibbonMark } from '../bits.tsx'
import { AT_ONCE, firstAuthor, whereFrom } from '../home/authors.ts'
import { Peek, type Box } from '../shelf/Peek.tsx'
import { authorsTogether } from '../shelf/together.ts'
import { getLibrary, save, useStore, type BookView } from '../store.ts'
import { Covers } from './Covers.tsx'
import { books, whoseOptions } from './Timeline.tsx'
import { whoseBooks, type Whose } from './times.ts'
import drawn from './world.json'

type Land = [outline: string, x: number, y: number, squares: number]
const LANDS = drawn.lands as unknown as Record<string, Land>
/** Books by authors nobody could place. */
const NOWHERE = '??'

const STEPS = [
  { upTo: 1, says: '1 book' },
  { upTo: 5, says: '2 to 5' },
  { upTo: 20, says: '6 to 20' },
  { upTo: Infinity, says: 'more than 20' },
]
const step = (n: number) => STEPS.findIndex((s) => n <= s.upTo) + 1

/* ---------- Asking where authors are from ---------- */

const asked = new Set<string>()
let asking = false
let left = 0
const watching = new Set<() => void>()
const setLeft = (n: number) => {
  left = n
  watching.forEach((w) => w())
}
const watch = (w: () => void) => {
  watching.add(w)
  return () => watching.delete(w)
}

const unplaced = () => (getLibrary()?.books ?? []).filter((b) => !b.country && firstAuthor(b.authors))
const waiting = () => [...new Set(unplaced().map((b) => firstAuthor(b.authors)))].filter((n) => !asked.has(n))

async function ask() {
  asking = true
  try {
    for (let names = waiting(); names.length; names = waiting()) {
      setLeft(names.length)
      const some = names.slice(0, AT_ONCE)
      const from = await whereFrom(some)
      // Nobody answered. The next time the map is opened is soon enough to try again.
      if (!from) return
      some.forEach((n) => asked.add(n))
      const of = Object.fromEntries(unplaced().flatMap((b) => (from.has(firstAuthor(b.authors)) ? [[b.id, from.get(firstAuthor(b.authors))!]] : [])))
      if (Object.keys(of).length) save({ do: 'countries', of }, false)
    }
  } finally {
    asking = false
    setLeft(0)
  }
}

/** Looks up the authors of books that don't say, once the map is open. Counts the ones still to go. */
function useAuthors(): number {
  const list = useStore((s) => s.lib?.books)
  const offline = useStore((s) => s.offline)
  useEffect(() => {
    if (!asking && !offline && waiting().length) void ask()
  }, [list, offline])
  return useSyncExternalStore(watch, () => left)
}

/* ---------- The map ---------- */

const Lands = memo(function Lands({ counts, chosen }: { counts: Map<string, number>; chosen: string | null }) {
  const marked = [...counts].filter(([c]) => LANDS[c] && LANDS[c][3] < 7)
  return (
    <>
      {Object.entries(LANDS).map(([code, [d]]) => (
        <path key={code} d={d} data-land={code} className={`land step-${step(counts.get(code) ?? 0) * Number(counts.has(code))}`} />
      ))}
      {/* A country of a square or two is easy to miss, so it gets a marker. */}
      {marked.map(([code, n]) => (
        <rect key={code} x={LANDS[code][1] - 1.5} y={LANDS[code][2] - 1.5} width="3" height="3" data-land={code} className={`land pin step-${step(n)}`} />
      ))}
      {chosen && LANDS[chosen] && <path d={LANDS[chosen][0]} className="land-chosen" />}
    </>
  )
})

function Map_({ counts, chosen, onChoose, label, tip }: { counts: Map<string, number>; chosen: string | null; onChoose: (code: string) => void; label: string; tip: (code: string) => ReactNode }) {
  const [over, setOver] = useState<{ code: string; box: Box } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  /** The country under the finger, or the nearest one with books: some are only a few dots wide. */
  const landAt = (e: { clientX: number; clientY: number; target: EventTarget }, reach: number) => {
    const under = (e.target as Element).getAttribute('data-land')
    if (under && counts.has(under)) return under
    const box = svg.current!.getBoundingClientRect()
    const size = box.width / drawn.width
    let best: string | null = null
    let far = reach
    for (const code of counts.keys()) {
      const land = LANDS[code]
      const d = land ? Math.hypot(box.left + land[1] * size - e.clientX, box.top + land[2] * size - e.clientY) : Infinity
      if (d < far) [best, far] = [code, d]
    }
    return best ?? under
  }
  const boxOf = (code: string): Box => {
    const b = svg.current!.getBoundingClientRect()
    const size = b.width / drawn.width
    const [, x, y] = LANDS[code]
    return { left: b.left + x * size - 5, width: 10, top: b.top + y * size - 5, bottom: b.top + y * size + 5 }
  }
  const look = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    const code = landAt(e, 12)
    setOver((was) => (code === was?.code ? was : code ? { code, box: boxOf(code) } : null))
  }
  return (
    <div className="map">
      <svg
        ref={svg} viewBox={`0 0 ${drawn.width} ${drawn.height}`} role="img" aria-label={label} shapeRendering="crispEdges"
        onPointerMove={look} onPointerLeave={() => setOver(null)}
        onClick={(e) => {
          const code = landAt(e, 24)
          if (!code || !counts.has(code)) return
          setOver(null)
          onChoose(code)
        }}
        style={{ cursor: over && counts.has(over.code) ? 'pointer' : undefined }}
      >
        <Lands counts={counts} chosen={chosen} />
      </svg>
      {over && <Peek box={over.box} gap={[6, 8]}>{tip(over.code)}</Peek>}
    </div>
  )
}

export function WorldMap({ books: all, readers, onOpen, onClose }: { books: BookView[]; readers: Reader[]; onOpen: (id: string) => void; onClose: () => void }) {
  const [who, setWho] = useState<Whose>('all')
  const [chosen, setChosen] = useState<string | null>(null)
  const left = useAuthors()
  const places = useMemo(() => {
    const out = new Map<string, BookView[]>()
    for (const b of whoseBooks(all, who)) out.set(b.country ?? NOWHERE, [...(out.get(b.country ?? NOWHERE) ?? []), b])
    return new Map([...out].sort((a, b) => Number(a[0] === NOWHERE) - Number(b[0] === NOWHERE) || b[1].length - a[1].length || countryName(a[0]).localeCompare(countryName(b[0]))))
  }, [all, who])
  const counts = useMemo(() => new Map([...places].filter(([c]) => c !== NOWHERE).map(([c, list]) => [c, list.length])), [places])
  const shown = chosen ? places.get(chosen) : undefined
  const placed = [...counts.values()].reduce((a, b) => a + b, 0)
  const nameOf = (code: string) => (code === NOWHERE ? 'Not sure where' : countryName(code))
  const heading = useRef<HTMLHeadingElement>(null)
  const choose = (code: string) => {
    setChosen(code)
    // The books turn up below the map, which on a phone may be out of sight.
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'nearest' })
    })
  }
  const by = (b: BookView) => readers.filter((r) => hasRead(b.by[r.id])).map((r) => r.id)
  const tip = (code: string) => {
    const here = places.get(code) ?? []
    return (
      <>
        <strong>{nameOf(code)}</strong>
        <span>{here.length ? books(here.length) : 'No books yet'}</span>
        {readers.map((r) => {
          const n = here.filter((b) => hasRead(b.by[r.id])).length
          return n ? <span key={r.id} className="peek-reader"><RibbonMark reader={r} /> {r.name} read {n}</span> : null
        })}
      </>
    )
  }

  return (
    <Panel title="Where our books come from" onClose={onClose} className="wide-panel">
      <div className="look-tools">
        <p className="look-sum" role="status">
          {counts.size > 0 ? `${books(placed)} by authors from ${counts.size} ${counts.size === 1 ? 'country' : 'countries'}.` : 'No countries yet.'}
          {left > 0 && ` Finding out where ${left} more ${left === 1 ? 'author is' : 'authors are'} from…`}
        </p>
        <Choice hideLabel label="Whose books" value={who} options={whoseOptions(readers, 'Every book')} onChange={setWho} />
      </div>
      <Map_
        counts={counts} chosen={shown ? chosen : null} onChoose={choose} tip={tip}
        label={`A map of the world, darker where more books come from. ${[...counts].slice(0, 3).map(([c, n]) => `${countryName(c)}: ${n}`).join(', ')}. Every country is in the list below.`}
      />
      <ul className="legend">
        {STEPS.map((s, i) => <li key={s.says}><i className={`step-${i + 1}`} /> {s.says}</li>)}
      </ul>

      {shown ? (
        <section className="place">
          <h3 ref={heading} tabIndex={-1}>{nameOf(chosen!)} <small>{books(shown.length)}</small></h3>
          <button type="button" className="link" onClick={() => setChosen(null)}>Every country</button>
          {chosen === NOWHERE && <p className="soft">You can say where an author is from yourself, under Edit details.</p>}
          <Covers list={authorsTogether(shown).map((book) => ({ book, by: by(book) }))} readers={readers} onOpen={onOpen} />
        </section>
      ) : (
        <ul className="countries">
          {[...places].map(([code, list]) => (
            <li key={code}>
              <button type="button" onClick={() => choose(code)}>
                <i className={code === NOWHERE ? 'unsure' : `step-${step(list.length)}`} />
                <span>{nameOf(code)}</span>
                <b>{list.length}</b>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
