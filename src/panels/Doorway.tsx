import { useEffect, useState, type ReactNode } from 'react'
import { CHARMS, RIBBONS, type CharmName, type Reader, type RibbonColour } from '../../shared/types.ts'
import { art, Button, Charm, ribbonStyle } from '../bits.tsx'
import { BOOKS_REPO, newKeyUrl } from '../home/github.ts'
import { chooseMe, connect, setUp, useStore } from '../store.ts'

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
      <img src={art('plant-2')} width={76} height={100} alt="" className="note-plant" />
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
            await setUp(name.trim() || 'Our bookshelf', readers.map((r) => ({ ...r, name: r.name.trim() })), 1)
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

/** A box for a key. Whole invite links work too. */
export function KeyForm({ label, button, start = '', onDone }: { label: string; button: string; start?: string; onDone?: () => void }) {
  const [key, setKey] = useState(start)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (k: string) => {
    setBusy(true)
    setProblem('')
    try {
      await connect(k)
      onDone?.()
    } catch (err) {
      setProblem((err as Error).message)
    }
    setBusy(false)
  }
  useEffect(() => void (start && go(start)), [])
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void go(key)
      }}
    >
      <label className="field">
        <span>{label}</span>
        <input type="password" value={key} autoComplete="off" spellCheck={false} placeholder="github_pat_…" onChange={(e) => setKey(e.target.value)} />
      </label>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <Button kind="main" type="submit" disabled={busy || !key.trim()}>{busy ? 'Opening…' : button}</Button>
    </form>
  )
}

export const KeySteps = () => (
  <ol className="steps">
    <li><a href={newKeyUrl()} target="_blank" rel="noreferrer">Open this form on GitHub</a>. Most of it is filled in already.</li>
    <li>Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick <b>{BOOKS_REPO.split('/')[1]}</b>.</li>
    <li>Press <b>Generate token</b>, copy it, and paste it here.</li>
  </ol>
)

export function Connect() {
  const trouble = useStore((s) => s.trouble)
  // An invite link carries the key after the #, which browsers never send to a website.
  const [invited] = useState(() => new URLSearchParams(location.hash.slice(1)).get('key') ?? '')
  const [first, setFirst] = useState(false)
  useEffect(() => {
    if (location.hash) history.replaceState(null, '', location.pathname)
  }, [])
  return (
    <Room>
      <h1>Come on in</h1>
      {trouble && <p className="problem" role="alert">{trouble}</p>}
      {first ? (
        <>
          <p>The books live in your own private GitHub repository. The shelf needs a key to it, once.</p>
          <KeySteps />
        </>
      ) : (
        <p>This shelf belongs to two people. If you’re one of them, open the invite link, or point your phone at the square code under Settings on a device that’s already in.</p>
      )}
      <KeyForm label={first ? 'Key' : 'Or paste the invite link'} button="Open the door" start={invited} />
      {!first && <p className="soft small">Putting up the shelf for the first time? <button type="button" className="link" onClick={() => setFirst(true)}>Make the key</button></p>}
    </Room>
  )
}

export function ChooseMe({ readers }: { readers: Reader[] }) {
  return (
    <Room>
      <h1>Who’s this?</h1>
      <div className="who">
        {readers.map((r) => (
          <button key={r.id} type="button" onClick={() => chooseMe(r.id)}>
            <Charm name={r.charm} size={48} />
            {r.name}
          </button>
        ))}
      </div>
    </Room>
  )
}
