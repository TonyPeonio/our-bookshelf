import { useMemo, useState } from 'react'
import { sayDay } from '../../shared/dates.ts'
import { planImport } from '../../shared/plan.ts'
import { SOURCE_WORDS, STATUS_WORDS, type ImportItem, type Library, type Status } from '../../shared/types.ts'
import { Button, Hearts } from '../bits.tsx'
import { api, complain, refresh, toast } from '../store.ts'

const CHUNK = 120
type Counts = { add: number; update: number; same: number; leave: number }
const books = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`
const rowKey = (i: ImportItem) => i.kind + i.externalId

/** Shows exactly what an import will do before it does it. */
export function Preview({
  lib, items, kind, extra, onBack, onDone,
}: {
  lib: Library
  items: ImportItem[]
  kind: 'log' | 'libby' | 'ku'
  /** Sent along with the last batch. */
  extra?: { kuNow?: string[]; libbyUrl?: string }
  onBack: () => void
  onDone: () => void
}) {
  const [skip, setSkip] = useState<ReadonlySet<string>>(new Set())
  const [status, setStatus] = useState<Record<string, Status | ''>>({})
  const [progress, setProgress] = useState<number | null>(null)
  const [limit, setLimit] = useState(150)

  const ready = useMemo(
    () => items.map((i) => (rowKey(i) in status ? { ...i, status: status[rowKey(i)] || null, finishedOn: status[rowKey(i)] === 'read' ? i.finishedOn : null } : i)),
    [items, status],
  )
  const steps = useMemo(() => planImport(lib.books, lib.sources, ready), [lib, ready])
  const news = steps.filter((s) => s.do !== 'same')
  const chosen = news.filter((s) => !skip.has(rowKey(s.item)))
  // A log with a column for each of you gives two rows for one book, so count books.
  const count = (of: typeof steps) => new Set(of.map((s) => s.bookId)).size
  const total = count(chosen)
  const added = count(chosen.filter((s) => s.do === 'add'))
  const changed = total - added
  const same = count(steps) - count(news)
  const mixed = new Set(items.map((i) => i.readers.join())).size > 1
  const brandNew = new Set(steps.filter((s) => s.do === 'add').map((s) => s.bookId))

  const run = async () => {
    const importId = crypto.randomUUID()
    const send = chosen.map((s) => s.item)
    const sum: Counts = { add: 0, update: 0, same: 0, leave: 0 }
    setProgress(0)
    try {
      for (let i = 0; i < Math.max(1, send.length); i += CHUNK) {
        const last = i + CHUNK >= send.length
        const done = await api<Counts>('POST', '/import', { importId, kind, items: send.slice(i, i + CHUNK), ...(last ? extra : {}) })
        for (const k of Object.keys(sum) as (keyof Counts)[]) sum[k] += done[k]
        setProgress(Math.min(1, (i + CHUNK) / Math.max(1, send.length)))
      }
      await refresh()
      toast({
        title: sum.add ? `${books(sum.add)} joined the shelf` : 'The shelf is up to date',
        text: [sum.update && `${books(sum.update)} updated`, sum.leave && `${sum.leave} you'd taken off stayed off`].filter(Boolean).join(', ') || undefined,
        action: sum.add
          ? { label: 'Undo', run: () => void api('POST', `/import/${importId}/undo`).then(refresh, complain) }
          : undefined,
      })
      onDone()
    } catch (e) {
      complain(e)
      await refresh()
      setProgress(null)
    }
  }

  if (progress !== null) {
    return (
      <div className="working" role="status">
        <p>Putting books on the shelf…</p>
        <div className="bar"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      </div>
    )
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
      {news.length > 0 && (
        <>
          <div className="preview-tools">
            <button type="button" className="link" onClick={() => setSkip(skip.size ? new Set() : new Set(news.map((s) => rowKey(s.item))))}>
              {skip.size ? 'Choose all' : 'Choose none'}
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
                      {[mixed && i.status && lib.readers.filter((r) => i.readers.includes(r.id)).map((r) => r.name).join(' and '), i.authors, kind === 'ku' && SOURCE_WORDS[i.kind], 'percent' in i && i.percent ? `${String(i.percent)}%` : '', i.finishedOn && `finished ${sayDay(i.finishedOn)}`]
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
        <Button kind="main" onClick={() => void run()} disabled={!chosen.length && !extra}>
          {chosen.length ? `Bring in ${books(total)}` : 'Done'}
        </Button>
        <Button kind="quiet" onClick={onBack}>Back</Button>
      </div>
    </div>
  )
}
