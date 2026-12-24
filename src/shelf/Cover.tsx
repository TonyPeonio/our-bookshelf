import { useState, type CSSProperties } from 'react'
import type { Book } from '../../shared/types.ts'
import { coverSrc, readable } from '../home/covers.ts'
import { clothFor, CLOTHS } from './palette.ts'

/** A book's front: its real cover, or a plain cloth one with the title stamped on. */
export function Cover({ book }: { book: Pick<Book, 'id' | 'title' | 'authors' | 'coverUrl' | 'spine'> }) {
  const src = coverSrc(book.coverUrl)
  const [bad, setBad] = useState<string | null>(null)
  const cloth = CLOTHS[clothFor(book)]
  return (
    <span className="cover" style={{ '--cloth': cloth.cloth, '--foil': cloth.foil } as CSSProperties}>
      {src && bad !== src ? (
        <img src={src} alt="" crossOrigin={readable(src) ? 'anonymous' : undefined} onError={() => setBad(src)} draggable={false} />
      ) : (
        <span className="cover-plain">
          <span>{book.title.split(':')[0]}</span>
          <small>{book.authors}</small>
        </span>
      )}
    </span>
  )
}
