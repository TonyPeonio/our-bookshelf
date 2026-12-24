import { memo, type ReactNode } from 'react'
import type { Reader, ReaderId } from '../../shared/types.ts'
import { ribbonStyle } from '../bits.tsx'
import { describe } from '../shelf/Bookcase.tsx'
import { Cover } from '../shelf/Cover.tsx'
import { BookPeek, Peek, usePeek } from '../shelf/Peek.tsx'
import type { BookView } from '../store.ts'

export interface Shown {
  book: BookView
  /** Whose ribbons hang from it. */
  by: ReaderId[]
  note?: ReactNode
}

/** Books lying face up, each with the ribbons of whoever read it. */
export const Covers = memo(function Covers({ list, readers, onOpen }: { list: Shown[]; readers: Reader[]; onOpen: (id: string) => void }) {
  const [peek, show] = usePeek<BookView>()
  return (
    <ul className="covers">
      {list.map(({ book, by, note }, i) => (
        <li key={book.id + i}>
          <button
            type="button" aria-label={describe(book, readers)} onClick={() => (show(null), onOpen(book.id))}
            onPointerEnter={(e) => e.pointerType === 'mouse' && show(book, e.currentTarget)} onPointerLeave={() => show(null)}
            onFocus={(e) => e.currentTarget.matches(':focus-visible') && show(book, e.currentTarget)} onBlur={() => show(null)}
          >
            <Cover book={book} lazy />
            {readers.filter((r) => by.includes(r.id)).map((r) => <span key={r.id} className={`ribbon done cut-${r.id}`} style={ribbonStyle(r.ribbon)} />)}
          </button>
          {note && <small>{note}</small>}
        </li>
      ))}
      {peek && <Peek box={peek.box} gap={[8, 24]}><BookPeek book={peek.of} readers={readers} /></Peek>}
    </ul>
  )
})
