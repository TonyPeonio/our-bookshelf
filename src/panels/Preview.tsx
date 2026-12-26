import { useMemo, useState } from 'react'
import { sayDay } from '../../shared/dates.ts'
import { rowKey, withoutMark } from '../home/file.ts'
import { sayTimes, SOURCE_WORDS, STATUS_WORDS, type ImportItem, type Library, type Status } from '../../shared/types.ts'
import { Button, Hearts } from '../bits.tsx'
import { asLeft, bringIn, complain, planned, toast } from '../store.ts'
import { TakenOff } from './TakenOff.tsx'

const books = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`

/** Shows exactly what an import will do before it does it. */
export function Preview({
  lib, items, kind, extra, onBack, onDone,
}: {
  lib: Library
  items: ImportItem[]
  kind: 'log' | 'libby' | 'ku' | 'goodreads'
  /** Saved along with the books. */
  extra?: { kuNow?: string[]; libbyUrl?: string }
  onBack: () => void
  onDone: () => void
}) {
  const [skip, setSkip] = useState<ReadonlySet<string>>(() => new Set(lib.skipped))
  const [status, setStatus] = useState<Record<string, Status | ''>>({})
  const [limit, setLimit] = useState(150)
  const [showOff, setShowOff] = useState(false)

  const left = useMemo(() => asLeft(items), [lib, items])
  const ready = useMemo(
    () => items.map((i, n) => {
      const said = status[rowKey(i)]
      if (said === undefined) return left[n]
      return said ? { ...i, status: said, finishedOn: said === 'read' ? i.finishedOn : null } : { ...withoutMark(i), unmark: !!i.status }
    }),
    [items, left, status],
  )
  const steps = useMemo(() => planned(ready), [lib, ready])
  const unmarked = useMemo(() => new Set(items.filter((i, n) => left[n] !== i).map(rowKey)), [items, left])
  const news = steps.filter((s) => s.do !== 'same' && s.do !== 'leave')
  // Taken off the shelf on purpose, so they stay off.
  const off = new Set(steps.filter((s) => s.do === 'leave').map((s) => s.bookId))
  const chosen = news.filter((s) => !skip.has(rowKey(s.item)))
  const skipped = news.map((s) => rowKey(s.item)).filter((key) => skip.has(key))
  const before = useMemo(() => new Set(lib.skipped), [lib])
  // A log with a column for each of you gives two rows for one book, so count books.
  const count = (of: typeof steps) => new Set(of.map((s) => s.bookId)).size
  const total = count(chosen)
  const added = count(chosen.filter((s) => s.do === 'add'))
  const changed = total - added
  const same = count(steps) - count(news) - off.size
  const mixed = new Set(items.map((i) => i.readers.join())).size > 1
  const brandNew = new Set(steps.filter((s) => s.do === 'add').map((s) => s.bookId))

  const run = () => {
    try {
      const { counts: sum, undo } = bringIn(chosen.map((s) => s.item), { ...extra, skipped })
      toast({
        title: sum.add ? `${books(sum.add)} joined the shelf` : 'The shelf is up to date',
        text: sum.update ? `${books(sum.update)} updated` : undefined,
        action: sum.add ? { label: 'Undo', run: undo } : undefined,
      })
      onDone()
    } catch (e) {
      complain(e)
    }
  }

  const setAll = (s: Status | '') => setStatus((old) => ({ ...old, ...Object.fromEntries(news.map((n) => [rowKey(n.item), s])) }))

  return (
    <div className="preview">
      <p className="preview-sum">
        {[added && `${books(added)} to add`, changed && `${books(changed)} you already have will be updated`, same && `${books(same)} unchanged`]
          .filter(Boolean)
          .join(', ') || 'Nothing new here'}
        .
      </p>
      {off.size > 0 && (
        <div className="staying-off">
          <p>
            {off.size === 1 ? 'One book' : `${off.size} books`} you took off the shelf {off.size === 1 ? 'stays' : 'stay'} off.{' '}
            <button type="button" className="link" aria-expanded={showOff} onClick={() => setShowOff(!showOff)}>{showOff ? 'Hide' : 'See which'}</button>
          </p>
          {showOff && <TakenOff books={lib.removed.filter((b) => off.has(b.id))} />}
        </div>
      )}
      {news.length > 0 && (
        <>
          <div className="preview-tools">
            <button type="button" className="link" onClick={() => setSkip(skipped.length ? new Set() : new Set(news.map((s) => rowKey(s.item))))}>
              {skipped.length ? 'Choose all' : 'Choose none'}
            </button>
            <span className="soft">Set all to</span>
            {(['read', 'want', ''] as const).map((s) => (
              <button key={s} type="button" className="link" onClick={() => setAll(s)}>{s ? STATUS_WORDS[s] : 'Not marked'}</button>
            ))}
          </div>
          <ul className="preview-list">
            {news.slice(0, limit).map((s) => {
              const i = s.item
              const key = rowKey(i)
              return (
                <li key={key} className={skip.has(key) ? 'off' : ''}>
                  <input
                    type="checkbox" checked={!skip.has(key)} aria-label={`Bring in ${i.title}`}
                    onChange={() => {
                      const next = new Set(skip)
                      if (!next.delete(key)) next.add(key)
                      setSkip(next)
                    }}
                  />
                  <span className="preview-book">
                    <strong>{i.title}</strong>
                    <span className="soft">
                      {[unmarked.has(key) && !i.status && 'you took its mark away', skip.has(key) && before.has(key) && 'left out last time', mixed && i.status && lib.readers.filter((r) => i.readers.includes(r.id)).map((r) => r.name).join(' and '), i.authors, kind === 'ku' && SOURCE_WORDS[i.kind] + (i.current === false ? ', returned' : ''), 'percent' in i && i.percent ? `${String(i.percent)}%` : '', 'borrowed' in i && Number(i.borrowed) > 1 && `borrowed ${sayTimes(Number(i.borrowed))}`, i.libraries?.join(' and '), kind !== 'ku' && i.times && `read ${sayTimes(i.times)}`, i.finishedOn && `finished ${sayDay(i.finishedOn)}`]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  </span>
                  {i.rating ? <Hearts value={i.rating} size={11} /> : null}
                  {s.do === 'update' && !brandNew.has(s.bookId) && <span className="soft small">have it</span>}
                  <select aria-label={`Status of ${i.title}`} value={i.status ?? ''} onChange={(e) => setStatus({ ...status, [key]: e.target.value as Status | '' })}>
                    <option value="">Not marked</option>
                    {(Object.keys(STATUS_WORDS) as Status[]).map((k) => <option key={k} value={k}>{STATUS_WORDS[k]}</option>)}
                  </select>
                </li>
              )
            })}
          </ul>
          {news.length > limit && <button type="button" className="link" onClick={() => setLimit(limit + 400)}>Show more ({news.length - limit} below)</button>}
        </>
      )}
      <div className="row">
        <Button kind="main" onClick={() => void run()} disabled={!chosen.length && !extra && !skipped.length}>
          {chosen.length ? `Bring in ${books(total)}` : 'Done'}
        </Button>
        <Button kind="quiet" onClick={onBack}>Back</Button>
      </div>
    </div>
  )
}
