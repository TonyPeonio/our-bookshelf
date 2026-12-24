import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { hash, surname } from '../../shared/match.ts'
import { hasRead, type Reader } from '../../shared/types.ts'
import { art, ribbonStyle } from '../bits.tsx'
import type { BookView } from '../store.ts'
import { fitTitle, ORNAMENTS, packShelves, type Group, type Placed, type Shelf } from './layout.ts'
import { clothFor, CLOTHS } from './palette.ts'
import { BookPeek, Peek, usePeek } from './Peek.tsx'
import { volume } from './together.ts'

const FACES = [
  { family: "'Averia Serif Libre'", wide: 0.56, weight: 700 },
  { family: "'Alegreya SC'", wide: 0.53, weight: 500 },
  { family: "'Barlow Condensed'", wide: 0.4, weight: 500 },
  { family: "'IM Fell English'", wide: 0.51, weight: 400 },
  { family: "'Josefin Sans'", wide: 0.54, weight: 600 },
]

/** Chinese, Japanese and Korean stand upright on a spine. Everything else lies on its side. */
const UPRIGHT = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/

export function describe(book: BookView, readers: Reader[]): string {
  const who = readers.filter((r) => hasRead(book.by[r.id])).map((r) => r.name)
  const now = readers.filter((r) => book.by[r.id]?.status === 'reading').map((r) => r.name)
  return (
    `${book.title}${book.authors ? ` by ${book.authors}` : ''}. ` +
    (book.series ? `${book.seriesNo ? `Book ${book.seriesNo} of ` : 'Part of '}${book.series}. ` : '') +
    (who.length ? `Read by ${who.join(' and ')}. ` : '') +
    (now.length ? `${now.join(' and ')} reading now.` : who.length ? '' : 'Not read yet.')
  )
}

const Spine = memo(function Spine({
  at, readers, active, fresh, onOpen, onPeek,
}: { at: Placed; readers: Reader[]; active: boolean; fresh: boolean; onOpen: (id: string) => void; onPeek: (book: BookView | null, el?: Element) => void }) {
  const { book, w, h } = at
  // A set shares its lettering and its bands, and has a number at the top of every spine.
  const n = book.set?.look ?? hash(book.title)
  const no = book.set && volume(book.seriesNo)
  const face = FACES[n % FACES.length]
  const cloth = CLOTHS[clothFor(book)]
  const title = fitTitle(book.title, w, book.set ? h * 0.96 - 51 : h * 0.66, face.wide)
  const author = surname(book.authors)
  const authorSize = author ? Math.min(11, (w - 6) / (author.length * (face.wide + 0.03))) : 0
  return (
    <button
      type="button"
      id={'b-' + book.id}
      className={`spine ${book.set ? 'in-set' : `band-${(n >>> 4) % 6}`}${at.lean ? ' lean' : ''}${book.loved ? ' loved' : ''}${fresh ? ' fresh' : ''}`}
      style={{ left: at.x, width: w, height: h, '--cloth': cloth.cloth, '--foil': cloth.foil, fontFamily: face.family, fontWeight: face.weight } as CSSProperties}
      tabIndex={active ? 0 : -1}
      aria-label={describe(book, readers)}
      onClick={() => onOpen(book.id)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onPeek(book, e.currentTarget)}
      onPointerLeave={() => onPeek(null)}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && onPeek(book, e.currentTarget)}
      onBlur={() => onPeek(null)}
    >
      <span className="spine-body">
        {no && <span className="spine-no" style={{ fontSize: Math.min(13, (w - 4) / (no.length * 0.6)) }}>{no}</span>}
        <span className="spine-title" style={{ fontSize: title.size, WebkitLineClamp: title.lines, textOrientation: UPRIGHT.test(title.text) ? 'mixed' : undefined }}>{title.text}</span>
        {authorSize >= 7.5 && <span className="spine-author" style={{ fontSize: authorSize }}>{author}</span>}
      </span>
      {readers.map((r) => {
        const mine = book.by[r.id]
        if (!hasRead(mine) && mine?.status !== 'reading') return null
        return <span key={r.id} className={`ribbon cut-${r.id} ${hasRead(mine) ? 'done' : 'mid'}`} style={ribbonStyle(r.ribbon)} />
      })}
    </button>
  )
})

/** Libraries bigger than this only draw the shelves near the screen, so old phones keep up. */
const BIG = 240

const ShelfRow = memo(function ShelfRow({
  shelf, big, readers, activeId, freshId, onOpen, onPeek, children,
}: {
  shelf: Shelf
  big: boolean
  readers: Reader[]
  activeId: string | null
  freshId: string | null
  onOpen: (id: string) => void
  onPeek: (book: BookView | null, el?: Element) => void
  children?: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!big) return
    const watch = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '1000px 0px' })
    watch.observe(ref.current!)
    return () => watch.disconnect()
  }, [big])
  // A shelf we are about to scroll to has to exist first.
  const drawn = !big || near || shelf.books.some((b) => b.book.id === freshId || b.book.id === activeId)
  return (
    <div className="shelf" ref={ref}>
      <div className="shelf-back" />
      {shelf.ornament && (
        <img
          className="ornament" src={art(shelf.ornament.name)} alt="" style={{ left: shelf.ornament.x }}
          width={ORNAMENTS[shelf.ornament.name][0] * 2} height={ORNAMENTS[shelf.ornament.name][1] * 2}
        />
      )}
      {children}
      <div className="shelf-books">
        {drawn && shelf.books.map((at) => (
          <Spine key={at.book.id} at={at} readers={readers} active={activeId === at.book.id} fresh={freshId === at.book.id} onOpen={onOpen} onPeek={onPeek} />
        ))}
      </div>
      <div className="board">
        {shelf.tags.map((t) => (
          <span key={t.x} className="tag" style={{ left: t.x }}>{t.text}</span>
        ))}
      </div>
    </div>
  )
})

export function Bookcase({
  groups, readers, openId, freshId, onOpen, nook, empty,
}: { groups: Group[]; readers: Reader[]; openId: string | null; freshId: string | null; onOpen: (id: string) => void; nook: ReactNode; empty: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 190 })
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => {
      const height = parseFloat(getComputedStyle(el).getPropertyValue('--shelf-h'))
      setSize((s) => (s.width === el.clientWidth && s.height === height ? s : { width: el.clientWidth, height }))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const shelves = useMemo(() => (size.width ? packShelves(groups, size.width, size.height, 3) : []), [groups, size])
  const order = useMemo(() => shelves.flatMap((s) => s.books.map((b) => b.book.id)), [shelves])
  const [active, setActive] = useState<string | null>(null)
  const activeId = active && order.includes(active) ? active : (order[0] ?? null)

  // Bring a newly added or searched-for book into view.
  useEffect(() => {
    if (!freshId) return
    const el = document.getElementById('b-' + freshId)
    el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [freshId, shelves])

  const [peek, onPeek] = usePeek<BookView>()
  const open = useCallback(
    (id: string) => {
      setActive(id)
      onPeek(null)
      onOpen(id)
    },
    [onOpen, onPeek],
  )

  /** Arrow keys walk along a shelf and between shelves, so Tab doesn't have to visit every book. */
  const onKeyDown = (e: KeyboardEvent) => {
    if (!activeId || !(e.target as HTMLElement).classList.contains('spine')) return
    const row = shelves.findIndex((s) => s.books.some((b) => b.book.id === activeId))
    const here = shelves[row].books.find((b) => b.book.id === activeId)!
    const nearest = (s?: Shelf) =>
      s?.books.reduce<Placed | null>((best, b) => (!best || Math.abs(b.x - here.x) < Math.abs(best.x - here.x) ? b : best), null)?.book.id
    const i = order.indexOf(activeId)
    const to = {
      ArrowRight: order[i + 1], ArrowLeft: order[i - 1], ArrowDown: nearest(shelves[row + 1]), ArrowUp: nearest(shelves[row - 1]),
      Home: shelves[row].books[0].book.id, End: shelves[row].books.at(-1)!.book.id,
    }[e.key]
    if (!to) return
    e.preventDefault()
    setActive(to)
    document.getElementById('b-' + to)?.focus()
  }

  return (
    <div className="bookcase">
      <div className="crown" />
      <div className="inside" ref={ref} onKeyDown={onKeyDown}>
        {nook}
        <section aria-label="Books">
          {shelves.map((s, i) => (
            <ShelfRow
              key={i} shelf={s} big={order.length > BIG} readers={readers} freshId={freshId} onOpen={open} onPeek={onPeek}
              activeId={s.books.some((b) => b.book.id === activeId) ? activeId : null}
            >
              {i === 0 && !order.length && <div className="shelf-note">{empty}</div>}
            </ShelfRow>
          ))}
        </section>
      </div>
      <div className="plinth" />
      {peek && !openId && <Peek box={peek.box}><BookPeek book={peek.of} readers={readers} /></Peek>}
    </div>
  )
}
