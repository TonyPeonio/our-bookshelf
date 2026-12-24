import { useEffect, useState, type ReactNode } from 'react'
import { CHARMS, RIBBONS, type CharmName, type Reader, type RibbonColour } from '../../shared/types.ts'
import { Button, Charm, ribbonStyle } from '../bits.tsx'
import { api, refresh } from '../store.ts'

export type ReaderDraft = Omit<Reader, 'id'>

export function ReaderFields({ value, onChange, label, taken }: { value: ReaderDraft; onChange: (r: ReaderDraft) => void; label: string; taken?: RibbonColour }) {
  return (
    <fieldset className="reader-fields">
      <legend>{label}</legend>
      <label className="field">
        <span>Name</span>
        <input value={value.name} required maxLength={30} onChange={(e) => onChange({ ...value, name: e.target.value })} />
      </label>
      <div className="picks" role="group" aria-label={`${label}: ribbon`}>
        {(Object.keys(RIBBONS) as RibbonColour[]).map((r) => (
          <button
            key={r} type="button" className="pick-ribbon" aria-label={`${r} ribbon`} aria-pressed={value.ribbon === r} disabled={taken === r}
            style={ribbonStyle(r)} onClick={() => onChange({ ...value, ribbon: r })}
          />
        ))}
      </div>
      <div className="picks" role="group" aria-label={`${label}: charm`}>
        {CHARMS.map((c: CharmName) => (
          <button key={c} type="button" className="pick-charm" aria-label={c} aria-pressed={value.charm === c} onClick={() => onChange({ ...value, charm: c })}>
            <Charm name={c} />
          </button>
        ))}
      </div>
    </fieldset>
  )
}

const Room = ({ children, wide }: { children: ReactNode; wide?: boolean }) => (
  <main className="doorway">
    <div className={`note-card${wide ? ' wide' : ''}`}>
      <img src="/art/plant-2.png" width={76} height={100} alt="" className="note-plant" />
      {children}
    </div>
  </main>
)

export function Welcome() {
  const [name, setName] = useState('')
  const [readers, setReaders] = useState<[ReaderDraft, ReaderDraft]>([
    { name: '', ribbon: 'berry', charm: 'leaf' },
    { name: '', ribbon: 'lagoon', charm: 'moon' },
  ])
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Room wide>
      <h1>A bookshelf for two</h1>
      <p>Finished books get a little ribbon under the spine, one colour for each of you. Choose yours.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setProblem('')
          try {
            await api('POST', '/setup', { name: name.trim() || 'Our bookshelf', readers, me: 1 })
            await refresh()
          } catch (err) {
            setProblem((err as Error).message)
            setBusy(false)
          }
        }}
      >
        <div className="reader-pair">
          <ReaderFields label="You" value={readers[0]} taken={readers[1].ribbon} onChange={(r) => setReaders([r, readers[1]])} />
          <ReaderFields label="The other reader" value={readers[1]} taken={readers[0].ribbon} onChange={(r) => setReaders([readers[0], r])} />
        </div>
        <label className="field">
          <span>Name for the shelf</span>
          <input value={name} maxLength={60} placeholder="Our bookshelf" onChange={(e) => setName(e.target.value)} />
        </label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <Button kind="main" type="submit" disabled={busy || readers.some((r) => !r.name.trim())}>Put up the shelf</Button>
      </form>
    </Room>
  )
}

export function Join() {
  const [key, setKey] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const join = async (k: string) => {
    setBusy(true)
    setProblem('')
    try {
      await api('POST', '/join', { key: k })
      await refresh()
    } catch (err) {
      setProblem((err as Error).message)
      setBusy(false)
    }
  }
  // An invite link carries the key after the #, which browsers never send to a server.
  useEffect(() => {
    const invited = new URLSearchParams(location.hash.slice(1)).get('key')
    if (!invited) return
    history.replaceState(null, '', location.pathname)
    setKey(invited.replaceAll('-', ' '))
    void join(invited)
  }, [])
  return (
    <Room>
      <h1>Come on in</h1>
      <p>This shelf belongs to two people. If you’re one of them, type the six words of the house key.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void join(key)
        }}
      >
        <label className="field">
          <span>House key</span>
          <input value={key} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="six words, in order" onChange={(e) => setKey(e.target.value)} />
        </label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <Button kind="main" type="submit" disabled={busy || !key.trim()}>Open the door</Button>
      </form>
      <p className="soft small">It’s under Settings on a device that’s already in.</p>
    </Room>
  )
}

export function ChooseMe({ readers }: { readers: Reader[] }) {
  return (
    <Room>
      <h1>Who’s this?</h1>
      <div className="who">
        {readers.map((r) => (
          <button key={r.id} type="button" onClick={() => void api('PUT', `/me/${r.id}`).then(refresh)}>
            <Charm name={r.charm} size={48} />
            {r.name}
          </button>
        ))}
      </div>
    </Room>
  )
}
