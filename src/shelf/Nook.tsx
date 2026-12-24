import { useMemo } from 'react'
import type { Reader } from '../../shared/types.ts'
import { ribbonStyle } from '../bits.tsx'
import { seasonOf, seasonStart, type Light } from '../season.ts'
import type { BookView } from '../store.ts'
import { Cover } from './Cover.tsx'
import { Window } from './Window.tsx'

/** How many books the plant needs for each stage of growing. */
const STAGES = [1, 3, 6, 10, 15]

export function Nook({ books, readers, light, onOpen }: { books: BookView[]; readers: Reader[]; light: Light; onOpen: (id: string) => void }) {
  const now = new Date()
  const season = seasonOf(now)
  const reading = useMemo(() => {
    const each = readers.map((r) =>
      books
        .filter((b) => b.by[r.id]?.status === 'reading')
        .sort((a, b) => (b.by[r.id]!.startedOn ?? '').localeCompare(a.by[r.id]!.startedOn ?? '') || b.addedAt - a.addedAt)
        .map((book) => ({ book, reader: r })),
    )
    // Turn about, so a small screen with room for two still shows one each.
    return [0, 1].flatMap((i) => each.flatMap((mine) => mine.slice(i, i + 1)))
  }, [books, readers])
  const finished = useMemo(() => {
    const from = seasonStart(new Date())
    return books.reduce((n, b) => n + readers.filter((r) => b.by[r.id]?.status === 'read' && (b.by[r.id]!.finishedOn ?? '') >= from).length, 0)
  }, [books, readers])
  const stage = STAGES.filter((n) => finished >= n).length
  const plantText = finished
    ? `You two have finished ${finished} ${finished === 1 ? 'book' : 'books'} this ${season}. The plant has noticed.`
    : `Nothing finished yet this ${season}. The plant is patient.`

  return (
    <section className="nook" aria-label="Reading now">
      <div className="shelf-back" />
      <Window light={light} label={`The view outside: ${season}, ${light === 'day' ? 'daytime' : 'evening'}`} />
      <img className="nook-lamp" src={`/art/lantern${light === 'day' ? '' : '-lit'}.png`} width={52} height={84} alt="" />
      <div className="reading-now">
        {reading.map(({ book, reader }) => (
          <button key={book.id + reader.id} type="button" className="standing" onClick={() => onOpen(book.id)}>
            <span className="standing-book" aria-hidden="true">
              <Cover book={book} />
              <span className={`ribbon cut-${reader.id} mid`} style={ribbonStyle(reader.ribbon)} />
            </span>
            <span className="standing-name">{reader.name}<i>’s reading</i></span>
            <span className="sr"> {book.title}</span>
          </button>
        ))}
        {!reading.length && <p className="nook-note">Books you’re in the middle of stand here.</p>}
      </div>
      <img className="nook-plant" src={`/art/plant-${stage}.png`} width={76} height={100} alt={plantText} title={plantText} />
      <div className="nook-cat" aria-hidden="true" />
      <div className="board" />
    </section>
  )
}
