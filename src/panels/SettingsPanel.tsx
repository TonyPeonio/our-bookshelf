import { useEffect, useMemo, useState } from 'react'
import { renderSVG } from 'uqr'
import type { Library, Reader } from '../../shared/types.ts'
import { Button, Charm, Choice, Panel } from '../bits.tsx'
import { exportLibrary } from '../logFile.ts'
import { lightChoice, setLight, type LightChoice } from '../season.ts'
import type { Door } from '../home/home.ts'
import { askDoor, changeInvite, chooseMe, complain, save, signOut, toast } from '../store.ts'
import { ReaderFields, type ReaderDraft } from './Doorway.tsx'

export function SettingsPanel({ lib, onClose, onLight }: { lib: Library; onClose: () => void; onLight: () => void }) {
  const [name, setName] = useState(lib.name)
  const [light, setLightNow] = useState<LightChoice>(lightChoice())
  const [editing, setEditing] = useState<Reader | null>(null)
  return (
    <Panel title="Settings" onClose={onClose} className="settings-panel">
      <section>
        <Invite />
      </section>
      <section>
        <h3>You two</h3>
        {editing ? (
          <EditReader reader={editing} other={lib.readers.find((r) => r.id !== editing.id)!} onDone={() => setEditing(null)} />
        ) : (
          <ul className="people">
            {lib.readers.map((r) => (
              <li key={r.id}>
                <Charm name={r.charm} />
                <span>{r.name}{r.id === lib.me && <small className="soft"> on this device</small>}</span>
                <button type="button" className="link" onClick={() => setEditing(r)}>Change</button>
                {r.id !== lib.me && <button type="button" className="link" onClick={() => chooseMe(r.id)}>That’s me</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3>The room</h3>
        <div className="row wrap">
          <Choice
            label="Light" value={light} options={{ auto: 'Follows the clock', day: 'Always daytime', evening: 'Always evening' }}
            onChange={(v) => {
              setLight(v)
              setLightNow(v)
              onLight()
            }}
          />
          <label className="field">
            <span>Name of the shelf</span>
            <input
              value={name} maxLength={60} onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name.trim() !== lib.name && save({ do: 'rename', name: name.trim() })}
            />
          </label>
        </div>
      </section>
      <section>
        <h3>Your books are yours</h3>
        <p className="soft">Save everything as a spreadsheet, whenever you like.</p>
        <div className="row wrap">
          <Button onClick={() => void exportLibrary(lib).catch(complain)}>Save as Excel</Button>
          <Button
            kind="quiet"
            onClick={() => void signOut().catch(complain)}
          >
            Sign this device out
          </Button>
        </div>
      </section>
    </Panel>
  )
}

function Invite() {
  const [door, setDoor] = useState<Door | null>(null)
  const [problem, setProblem] = useState('')
  const [changing, setChanging] = useState(false)
  useEffect(() => void askDoor().then(setDoor, (e: Error) => setProblem(e.message)), [])
  // Inside the owner's own network the address is enough. From outside it takes the invite too.
  const link = door?.address ? door.address + (door.everywhere ? '#key=' + door.key : '') : ''
  const qr = useMemo(() => (link ? 'data:image/svg+xml,' + encodeURIComponent(renderSVG(link, { border: 2 })) : ''), [link])

  if (changing) {
    return (
      <>
        <h3>Make a new invite</h3>
        <p>This shuts out every phone that came in with the old invite. Then invite the other reader again with the new one.</p>
        <div className="row wrap">
          <Button
            kind="main"
            onClick={() =>
              void changeInvite().then((d) => {
                setDoor(d)
                setChanging(false)
                toast({ title: 'New invite made', text: 'The old one doesn’t work any more.' })
              }, complain)
            }
          >
            Make a new invite
          </Button>
          <Button kind="quiet" onClick={() => setChanging(false)}>Back</Button>
        </div>
      </>
    )
  }
  return (
    <div className="invite">
      <h3>{door && !door.everywhere ? 'Open it on another device' : 'Invite the other reader'}</h3>
      {qr ? <img src={qr} width={184} height={184} alt="QR code that opens this shelf on another phone" /> : <div className="no-code" />}
      <div>
        {problem ? <p className="soft">{problem}</p>
        : !door ? <p className="soft">Looking for the way in…</p>
        : !door.address ? <p className="soft">The shelf is only open on this computer for now.</p>
        : door.everywhere ? (
          <>
            <p>Point the other phone’s camera at this. They don’t need an account.</p>
            <p className="soft">Anyone with this code or link can change the shelf, so only share it with each other.</p>
          </>
        ) : (
          <>
            <p>Point a phone’s camera at this. It works on any device that has Tailscale turned on and is in your network.</p>
            <p className="soft">Nobody outside your network can open it.</p>
          </>
        )}
        {link && (
          <div className="row wrap">
            <Button onClick={() => void navigator.clipboard.writeText(link).then(() => toast({ title: 'Link copied' }), complain)}>{door?.everywhere ? 'Copy invite link' : 'Copy the link'}</Button>
            {door?.everywhere && door.own && <Button kind="quiet" onClick={() => setChanging(true)}>Lost a phone?</Button>}
          </div>
        )}
      </div>
    </div>
  )
}

function EditReader({ reader, other, onDone }: { reader: Reader; other: Reader; onDone: () => void }) {
  const [draft, setDraft] = useState<ReaderDraft>({ name: reader.name, ribbon: reader.ribbon, charm: reader.charm })
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save({ do: 'reader', reader: { ...draft, name: draft.name.trim(), id: reader.id } })
        onDone()
      }}
    >
      <ReaderFields label={reader.name} value={draft} taken={other.ribbon} onChange={setDraft} />
      <div className="row">
        <Button kind="main" type="submit" disabled={!draft.name.trim()}>Save</Button>
        <Button kind="quiet" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}
