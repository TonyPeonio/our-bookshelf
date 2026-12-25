import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { sayTimes, STATUS_WORDS, timesRead, type Reader } from '../../shared/types.ts'
import { Charm, Hearts } from '../bits.tsx'
import type { BookView } from '../store.ts'

export interface Box {
  left: number
  top: number
  bottom: number
  width: number
}

/** A small card beside whatever is being pointed at. It sits above everything, dialogs too. */
export function Peek({ box, gap = [18, 26], children }: { box: Box; gap?: [above: number, below: number]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [above, below] = gap
  useLayoutEffect(() => {
    const el = ref.current!
    if (!el.matches(':popover-open')) el.showPopover()
    const me = el.getBoundingClientRect()
    const left = Math.min(Math.max(8, box.left + box.width / 2 - me.width / 2), innerWidth - me.width - 8)
    const top = box.top - me.height - above
    setPos({ left, top: top > 8 ? top : box.bottom + below })
  }, [box, above, below, children])
  return (
    <div ref={ref} className="peek" popover="manual" style={pos ?? { visibility: 'hidden' }} aria-hidden="true">
      {children}
    </div>
  )
}

export const BookPeek = ({ book, readers }: { book: BookView; readers: Reader[] }) => (
  <>
    <strong>{book.title}</strong>
    {book.authors && <span>{book.authors}</span>}
    {book.series && <span className="soft">{book.series}{book.seriesNo ? `, book ${book.seriesNo}` : ''}</span>}
    {book.lent.length > 0 && <span className="soft">Borrowed with {book.lent.map((c) => c.name).join(' and ')}</span>}
    {readers.map((r) => {
      const mine = book.by[r.id]
      if (!mine) return null
      return (
        <span key={r.id} className="peek-reader">
          <Charm name={r.charm} size={12} />
          {r.name}: {STATUS_WORDS[mine.status].toLowerCase()}{mine.status === 'read' ? timesRead(mine) > 1 && ` ${sayTimes(timesRead(mine))}` : timesRead(mine) > 0 && ' again'}
          {mine.rating && <Hearts value={mine.rating} size={9} />}
        </span>
      )
    })}
  </>
)

/** Waits a moment before showing a card, and puts it away when the page moves. */
export function usePeek<T>(): [{ of: T; box: Box } | null, (of: T | null, el?: Element) => void] {
  const [peek, setPeek] = useState<{ of: T; box: Box } | null>(null)
  const wait = useRef(0)
  const show = useCallback((of: T | null, el?: Element) => {
    clearTimeout(wait.current)
    if (of && el) wait.current = window.setTimeout(() => setPeek({ of, box: el.getBoundingClientRect() }), 160)
    else setPeek(null)
  }, [])
  useEffect(() => {
    const hide = () => setPeek(null)
    // Not only the page scrolls. Dialogs do too.
    addEventListener('scroll', hide, { passive: true, capture: true })
    return () => {
      clearTimeout(wait.current)
      removeEventListener('scroll', hide, { capture: true })
    }
  }, [])
  return [peek, show]
}
