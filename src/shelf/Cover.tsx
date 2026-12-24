import { useState, type CSSProperties } from 'react'
import type { Book } from '../../shared/types.ts'
import { coverSrc, readable } from '../home/covers.ts'
import { clothFor, CLOTHS } from './palette.ts'
import type { SeriesSet } from './sets.ts'

/** A book's front: its real cover, or a plain cloth one with the title stamped on. */
export function Cover({ book, lazy }: { book: Pick<Book, 'id' | 'title' | 'authors' | 'coverUrl' | 'spine'> & { set?: SeriesSet | null }; lazy?: boolean }) {
  const src = coverSrc(book.coverUrl)
  const [bad, setBad] = useState<string | null>(null)
  const cloth = CLOTHS[clothFor(book)]
  const title = book.title.split(':')[0]
  // Long words shrink the lettering, so none has to break in the middle.
  const long = Math.max(...title.split(/[\s-]+/).map((w) => w.length))
  return (
    <span className="cover" style={{ '--cloth': cloth.cloth, '--foil': cloth.foil, '--long': long } as CSSProperties}>
      {src && bad !== src ? (
        <img loading={lazy ? 'lazy' : undefined} src={src} alt="" crossOrigin={readable(src) ? 'anonymous' : undefined} onError={() => setBad(src)} draggable={false} />
      ) : (
        <span className="cover-plain">
          <span>{title}</span>
          <small>{book.authors}</small>
        </span>
      )}
    </span>
  )
}
