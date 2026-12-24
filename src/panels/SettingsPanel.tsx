import { useEffect, useMemo, useState } from 'react'
import { renderSVG } from 'uqr'
import type { Library, Reader } from '../../shared/types.ts'
import { Button, Charm, Choice, Panel } from '../bits.tsx'
import { exportLibrary } from '../logFile.ts'
import { lightChoice, setLight, type LightChoice } from '../season.ts'
import { api, complain, refresh, toast } from '../store.ts'
import { ReaderFields, type ReaderDraft } from './Doorway.tsx'

export function SettingsPanel({ lib, onClose, onLight }: { lib: Library; onClose: () => void; onLight: () => void }) {
  const [name, setName] = useState(lib.name)
  const [light, setLightNow] = useState<LightChoice>(lightChoice())
  const [editing, setEditing] = useState<Reader | null>(null)
  return (
    <Panel title="Settings" onClose={onClose} className="settings-panel">
      <section>
        <h3>Invite the other reader</h3>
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
                {r.id !== lib.me && <button type="button" className="link" onClick={() => void api('PUT', `/me/${r.id}`).then(refresh, complain)}>That’s me</button>}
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
              onBlur={() => name.trim() && name.trim() !== lib.name && void api('PATCH', '/household', { name: name.trim() }).then(refresh, complain)}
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
            onClick={() => {
              onClose()
              void api('POST', '/leave').then(refresh, complain)
            }}
          >
            Sign this device out
          </Button>
        </div>
      </section>
    </Panel>
  )
}

function Invite() {
  const [key, setKey] = useState('')
  const [sure, setSure] = useState(false)
  useEffect(() => void api<{ key: string }>('GET', '/household/key').then((r) => setKey(r.key), complain), [])
  const link = `${location.origin}/#key=${key}`
  const qr = useMemo(() => (key ? 'data:image/svg+xml,' + encodeURIComponent(renderSVG(link, { border: 2 })) : ''), [key, link])
  if (!key) return <p className="soft">Finding the key…</p>
  return (
    <div className="invite">
      <img src={qr} width={148} height={148} alt="QR code that opens this shelf on another phone" />
      <div>
        <p>Point the other phone’s camera at this, or type the house key:</p>
        <p className="house-key">{key.replaceAll('-', ' ')}</p>
        <div className="row wrap">
          <Button onClick={() => void navigator.clipboard.writeText(link).then(() => toast({ title: 'Invite link copied' }), complain)}>Copy invite link</Button>
          {sure ? (
            <Button
              kind="danger"
              onClick={() =>
                void api<{ key: string }>('POST', '/household/key').then((r) => {
                  setKey(r.key)
                  setSure(false)
                  toast({ title: 'New key made', text: 'Every other device has been signed out.' })
                }, complain)
              }
            >
              Yes, sign other devices out
            </Button>
          ) : (
            <Button kind="quiet" onClick={() => setSure(true)}>Make a new key</Button>
          )}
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
        void api('PATCH', `/readers/${reader.id}`, draft).then(async () => {
          await refresh()
          onDone()
        }, complain)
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
