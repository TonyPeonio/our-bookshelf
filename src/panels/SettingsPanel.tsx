import { useMemo, useState } from 'react'
import { renderSVG } from 'uqr'
import type { Library, Reader } from '../../shared/types.ts'
import { Button, Charm, Choice, Panel } from '../bits.tsx'
import { exportLibrary } from '../logFile.ts'
import { lightChoice, setLight, type LightChoice } from '../season.ts'
import { chooseMe, complain, inviteLink, save, signOut, toast } from '../store.ts'
import { allKeysUrl } from '../home/github.ts'
import { KeyForm, KeySteps, ReaderFields, type ReaderDraft } from './Doorway.tsx'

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
  const [renewing, setRenewing] = useState(false)
  const link = inviteLink()
  const qr = useMemo(() => 'data:image/svg+xml,' + encodeURIComponent(renderSVG(link, { border: 2 })), [link])
  if (renewing) {
    return (
      <>
        <h3>Swap the key</h3>
        <p>
          First delete the old key on <a href={allKeysUrl} target="_blank" rel="noreferrer">GitHub’s list of keys</a>. That shuts out every device at once. Then make a new one:
        </p>
        <KeySteps />
        <KeyForm
          label="New key" button="Use the new key"
          onDone={() => {
            setRenewing(false)
            toast({ title: 'New key in place', text: 'Invite the other reader again with the new code.' })
          }}
        />
        <Button kind="quiet" onClick={() => setRenewing(false)}>Back</Button>
      </>
    )
  }
  return (
    <div className="invite">
      <h3>Invite the other reader</h3>
      <img src={qr} width={184} height={184} alt="QR code that opens this shelf on another phone" />
      <div>
        <p>Point the other phone’s camera at this. They don’t need an account.</p>
        <p className="soft">Anyone with this code or link can change the shelf, so only share it with each other.</p>
        <div className="row wrap">
          <Button onClick={() => void navigator.clipboard.writeText(link).then(() => toast({ title: 'Invite link copied' }), complain)}>Copy invite link</Button>
          <Button kind="quiet" onClick={() => setRenewing(true)}>Lost a phone?</Button>
        </div>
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
