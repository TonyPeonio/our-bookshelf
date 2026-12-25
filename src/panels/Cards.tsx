import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import type { Card } from '../../shared/types.ts'
import { Button, Icon } from '../bits.tsx'
import { CARD_COLOURS } from '../home/cards.ts'
import { CLOTHS } from '../shelf/palette.ts'
import { newCard, removeCard, saveCard } from '../store.ts'

const band = (colour: string) => ({ '--band': (CLOTHS[colour] ?? CLOTHS.stone).cloth }) as CSSProperties

/**
 * Library cards in paper pockets, like the one glued into the back of a library book.
 * Picking a card slides it out of its pocket, and then it gets its stamp.
 */
export function CardPockets({ cards, chosen, label, first, stamps = 0, onPick }: {
  cards: Card[]
  chosen: string[]
  label: string
  /** What to say while there are no cards at all. */
  first: string
  /** Goes up whenever the chosen card is used, and stamps it again. */
  stamps?: number
  onPick: (id: string, yes: boolean) => void
}) {
  const [writing, setWriting] = useState(false)
  /** The one that was just picked. The others were stamped long ago, so they hold still. */
  const [fresh, setFresh] = useState<string | null>(null)
  const here = useRef<HTMLDivElement>(null)
  const focusNext = useRef('')
  const id = useId()
  useEffect(() => {
    if (writing || !focusNext.current) return
    here.current?.querySelector<HTMLElement>(focusNext.current)?.focus()
    focusNext.current = ''
  }, [writing])

  const pick = (card: string, yes: boolean) => {
    setFresh(yes ? card : null)
    onPick(card, yes)
  }
  const close = (card?: string) => {
    focusNext.current = card ? `[data-card="${card}"]` : '[data-new]'
    setWriting(false)
    if (card) pick(card, true)
  }

  return (
    <div className="borrowed" ref={here}>
      {cards.length > 0 && (
        <>
          <div className="borrowed-head">
            <p id={id}>{label}</p>
            {!writing && <button type="button" className="link small" data-new onClick={() => setWriting(true)}>New card</button>}
          </div>
          <div className="pockets" role="group" aria-labelledby={id}>
            {cards.map((c) => {
              const out = chosen.includes(c.id)
              return (
                <button key={c.id} type="button" className="pocket" data-card={c.id} title={c.name} aria-pressed={out} style={band(c.colour)} onClick={() => pick(c.id, !out)}>
                  <span className="library-card">
                    <span>{c.name}</span>
                    {out && <i key={stamps} className={fresh === c.id || stamps ? 'stamp falls' : 'stamp'}><Icon name="stamp" /></i>}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}
      {!cards.length && !writing && <button type="button" className="link" data-new onClick={() => setWriting(true)}>{first}</button>}
      {writing && <NameCard onDone={close} />}
    </div>
  )
}

function NameCard({ onDone }: { onDone: (id?: string) => void }) {
  const [name, setName] = useState('')
  return (
    <form
      className="name-card"
      onSubmit={(e) => {
        e.preventDefault()
        onDone(newCard(name.trim()))
      }}
      onKeyDown={(e) => {
        // Escape closes this, not the whole panel.
        if (e.key !== 'Escape') return
        e.preventDefault()
        onDone()
      }}
    >
      <label className="field">
        <span>Which library, or whose card</span>
        <input autoFocus required maxLength={60} value={name} placeholder="Town library" onChange={(e) => setName(e.target.value)} />
      </label>
      <Button kind="main" type="submit" disabled={!name.trim()}>Add card</Button>
      <Button kind="quiet" onClick={() => onDone()}>Cancel</Button>
      <p className="soft small">A name is enough. Leave the card’s number and PIN out.</p>
    </form>
  )
}

/** All the cards, in Settings. */
export function CardList({ cards }: { cards: Card[] }) {
  const [editing, setEditing] = useState<Card | null>(null)
  const [adding, setAdding] = useState(false)
  if (adding) return <NameCard onDone={() => setAdding(false)} />
  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          saveCard({ ...editing, name: editing.name.trim() })
          setEditing(null)
        }}
      >
        <label className="field">
          <span>Which library, or whose card</span>
          <input autoFocus required maxLength={60} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
        </label>
        <fieldset className="cloths">
          <legend>Colour</legend>
          {CARD_COLOURS.map((c) => (
            <button key={c} type="button" aria-label={c} title={c} aria-pressed={editing.colour === c} style={{ background: CLOTHS[c].cloth }} onClick={() => setEditing({ ...editing, colour: c })} />
          ))}
        </fieldset>
        <div className="row">
          <Button kind="main" type="submit" disabled={!editing.name.trim()}>Save</Button>
          <Button kind="quiet" onClick={() => setEditing(null)}>Cancel</Button>
        </div>
      </form>
    )
  }
  return (
    <>
      <p className="soft">Note which card you borrowed a book with, when you add it or on the book’s own page.</p>
      {cards.length > 0 && (
        <ul className="people">
          {cards.map((c) => (
            <li key={c.id}>
              <i className="card-mark" style={band(c.colour)} aria-hidden="true" />
              <span>{c.name}</span>
              <button type="button" className="link" aria-label={`Change ${c.name}`} onClick={() => setEditing(c)}>Change</button>
              <button type="button" className="link" aria-label={`Remove ${c.name}`} onClick={() => removeCard(c)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <Button onClick={() => setAdding(true)}>Add a card</Button>
    </>
  )
}
