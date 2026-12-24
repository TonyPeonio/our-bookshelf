import { useState, type CSSProperties } from 'react'
import { hash } from '../../shared/match.ts'
import type { Book } from '../../shared/types.ts'
import { clothFor, CLOTHS } from './palette.ts'

/** Covers come through our own server. The hash changes when the picture does. */
export const coverSrc = (b: Pick<Book, 'id' | 'coverUrl'>) =>
  b.coverUrl ? `/api/covers/${b.id}?v=${hash(b.coverUrl).toString(36)}` : null

/** A book's front: its real cover, or a plain cloth one with the title stamped on. */
export function Cover({ book }: { book: Pick<Book, 'id' | 'title' | 'authors' | 'coverUrl' | 'spine'> }) {
  const src = coverSrc(book)
  const [bad, setBad] = useState<string | null>(null)
  const cloth = CLOTHS[clothFor(book)]
  return (
    <span className="cover" style={{ '--cloth': cloth.cloth, '--foil': cloth.foil } as CSSProperties}>
      {src && bad !== src ? (
        <img src={src} alt="" onError={() => setBad(src)} draggable={false} />
      ) : (
        <span className="cover-plain">
          <span>{book.title.split(':')[0]}</span>
          <small>{book.authors}</small>
        </span>
      )}
    </span>
  )
}
