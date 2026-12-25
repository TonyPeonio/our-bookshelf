import { useState } from 'react'
import type { RemovedBook } from '../../shared/types.ts'
import { save } from '../store.ts'

const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Books that were taken off the shelf, newest first, each with a way back. */
export function TakenOff({ books }: { books: RemovedBook[] }) {
  const [all, setAll] = useState(false)
  const few = 5
  return (
    <>
      <ul className="taken-off" aria-label="Books taken off the shelf">
        {(all ? books : books.slice(0, few)).map((b) => (
          <li key={b.id}>
            <span>
              {b.title}
              <small className="soft">{[b.authors, `taken off ${day(b.removedAt)}`].filter(Boolean).join(', ')}</small>
            </span>
            <button type="button" className="link" aria-label={`Put back ${b.title}`} onClick={() => save({ do: 'putBack', id: b.id })}>Put back</button>
          </li>
        ))}
      </ul>
      {books.length > few && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${books.length}`}</button>}
    </>
  )
}
