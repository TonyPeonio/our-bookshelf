import { useMemo, useState } from 'react'
import { renderSVG } from 'uqr'
import type { Library, Reader } from '../../shared/types.ts'
import { Button, Charm, Choice, Panel, Tick } from '../bits.tsx'
import { exportLibrary } from '../logFile.ts'
import { lightChoice, setLight, type LightChoice } from '../season.ts'
import { changeInvite, chooseMe, complain, inviteLink, save, signOut, toast } from '../store.ts'
import { CardList } from './Cards.tsx'
import { TakenOff } from './TakenOff.tsx'
import { ReaderFields, type ReaderDraft } from './Doorway.tsx'

export function SettingsPanel({ lib, onClose, onGoodreads, onLight }: { lib: Library; onClose: () => void; onGoodreads: () => void; onLight: () => void }) {
  const me = lib.readers.find((r) => r.id === lib.me)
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
        {me && !editing && (
          <Tick checked={!!me.earlier} onChange={(earlier) => save({ do: 'reader', reader: { ...me, earlier } })}>
            When I’ve read a later book in a series, count the ones before it as read
          </Tick>
        )}
      </section>
      <section>
        <h3>Library cards</h3>
        <CardList cards={lib.cards} />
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
      {lib.removed.length > 0 && (
        <section>
          <h3>Taken off the shelf</h3>
          <p className="soft">These stay off when you bring in a list again. Only you can put them back, here or by adding them yourself.</p>
          <TakenOff books={lib.removed} />
        </section>
      )}
      <section>
        <h3>Your books are yours</h3>
        <p className="soft">Save everything as a spreadsheet, whenever you like, or send your own books to Goodreads.</p>
        <div className="row wrap">
          <Button onClick={() => void exportLibrary(lib).catch(complain)}>Save as Excel</Button>
          <Button onClick={onGoodreads}>Send to Goodreads</Button>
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
  const [changing, setChanging] = useState(false)
  const link = inviteLink()
  const qr = useMemo(() => 'data:image/svg+xml,' + encodeURIComponent(renderSVG(link, { border: 2 })), [link])

  if (changing) {
    return (
      <>
        <h3>Make a new invite</h3>
        <p>This shuts out every phone that came in with the old invite. Then invite the other reader again with the new one.</p>
        <div className="row wrap">
          <Button
            kind="main"
            onClick={() =>
              void changeInvite().then(() => {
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
      <h3>Invite the other reader</h3>
      <img src={qr} width={184} height={184} alt="QR code that opens this shelf on another phone" />
      <div>
        <p>Point the other phone’s camera at this. They don’t need an account.</p>
        <p className="soft">Anyone with this code or link can change the shelf, so only share it with each other. Keep a copy of the link somewhere safe.</p>
        <div className="row wrap">
          <Button onClick={() => void navigator.clipboard.writeText(link).then(() => toast({ title: 'Invite link copied' }), complain)}>Copy invite link</Button>
          <Button kind="quiet" onClick={() => setChanging(true)}>Lost a phone?</Button>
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
        save({ do: 'reader', reader: { ...reader, ...draft, name: draft.name.trim() } })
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
