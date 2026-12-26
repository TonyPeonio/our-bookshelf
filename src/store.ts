import { useMemo, useSyncExternalStore } from 'react'
import type { Book, Card, FoundBook, ImportItem, Library, Reader, ReaderId, Reading, ReadingFields, Source } from '../shared/types.ts'
import { cardOf, freeColour } from './home/cards.ts'
import { safeCoverUrl } from './home/covers.ts'
import { clearDrawer, keepWaiting, leftBehind, saveCopy, saveKey, saveMe, savedCopy, savedKey, savedMe } from './home/drawer.ts'
import { leaveUnmarked, planFor, takenOff, type Change, type Outcome, type ShelfFile, type WholeSeries } from './home/file.ts'
import { Home, KEY_SHAPE, Trouble } from './home/home.ts'
import { readBefore } from './home/own.ts'
import { Keeper, type Copy, type Told } from './home/keeper.ts'
import { lengths } from './shelf/length.ts'
import { matchSets, type SeriesSet } from './shelf/sets.ts'
import { places } from './shelf/together.ts'

export interface Toast {
  id: number
  title: string
  text?: string
  charm?: Reader['charm']
  action?: { label: string; run: () => void }
}

interface State {
  phase: 'loading' | 'connect' | 'welcome' | 'choose' | 'ready'
  lib: Library | null
  offline: boolean
  /** Something that keeps the shelf from saving, in words. */
  trouble: string | null
  toasts: Toast[]
}

let state: State = { phase: 'loading', lib: null, offline: false, trouble: null, toasts: [] }
const listeners = new Set<() => void>()
const set = (next: Partial<State>) => {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}
export const useStore = <T,>(pick: (s: State) => T): T =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => pick(state),
  )
export const getLibrary = () => state.lib

/* ---------- Little notices ---------- */

let toastId = 0
export function toast(t: Omit<Toast, 'id'>, ms = 5200) {
  const id = ++toastId
  set({ toasts: [...state.toasts.slice(-2), { ...t, id }] })
  setTimeout(() => dropToast(id), t.action ? 9000 : ms)
}
export const dropToast = (id: number) => set({ toasts: state.toasts.filter((t) => t.id !== id) })
export const complain = (e: unknown) =>
  toast({ title: "That didn't work", text: e instanceof Error ? e.message : 'Try again in a moment.' })

/* ---------- Loading and staying in step with each other ---------- */

const home = new Home()
let keeper: Keeper | null = null
/** False when the device is too full to keep unsaved changes, so closing the tab would lose them. */
let safe = true

function toLibrary(f: ShelfFile, me: ReaderId | null): Library {
  const off = new Set(f.books.filter((b) => b.removedAt).map((b) => b.id))
  const onShelf = <T extends { bookId: string }>(list: T[]) => (off.size ? list.filter((x) => !off.has(x.bookId)) : list)
  const { rev, name, libbyUrl, readers } = f
  return {
    rev, name, libbyUrl, me, readers, cards: f.cards.filter((c) => !c.gone),
    removed: off.size ? takenOff(f) : [], skipped: f.skipped,
    books: off.size ? f.books.filter((b) => !off.has(b.id)) : f.books, readings: onShelf(f.readings), sources: onShelf(f.sources),
  }
}

let hold = false
let hush = false
let later: ReturnType<typeof setTimeout> | undefined
function show(file: ShelfFile | null) {
  clearTimeout(later)
  later = undefined
  if (hold) return
  const me = savedMe()
  set(file ? { lib: toLibrary(file, me), phase: me ? 'ready' : 'choose' } : { lib: null, phase: 'welcome' })
}

const told: Told = {
  shelf(file) {
    // Covers and colours trickle in. Redrawing a big shelf for every single one would be a lot of redrawing.
    if (hush) later ??= setTimeout(() => keeper && show(keeper.shelf), 1000)
    else show(file)
  },
  trouble(t) {
    if (!t) return void ((state.offline || state.trouble) && set({ offline: false, trouble: null }))
    if (t.kind === 'key') void lockedOut()
    else set({ offline: t.kind === 'offline', trouble: t.kind === 'offline' ? null : t.message })
  },
  waiting(changes) {
    safe = keepWaiting(changes)
  },
  copy: (c) => void saveCopy(c),
}

function open(copy: Copy | null) {
  keeper?.stop()
  try {
    keeper = new Keeper(home, told, copy)
  } catch {
    // A saved copy this page can't read. The real one is at home.
    keeper = new Keeper(home, told)
  }
  return keeper
}

async function forget() {
  keeper?.stop()
  keeper = null
  home.key = null
  await clearDrawer()
  set({ phase: 'connect', lib: null, offline: false, trouble: null })
}

/** Tries an invite, and the one this device already had. */
async function letIn(invited?: string | null): Promise<'in' | 'nobody home' | 'no'> {
  const kept = savedKey()
  for (const key of new Set([invited ?? kept, kept])) {
    try {
      if (!(await home.door(key))) return 'nobody home'
      useKey(key!)
      return 'in'
    } catch (e) {
      if (!(e instanceof Trouble && e.kind === 'key')) throw e
    }
  }
  return 'no'
}
function useKey(key: string) {
  home.key = key
  saveKey(key)
}

/** The invite was turned down. Knock once more, in case another tab has the new one, before forgetting everything. */
let checking = false
async function lockedOut() {
  if (checking) return
  checking = true
  const answer = await letIn().catch(() => 'in')
  checking = false
  if (answer !== 'no') return void keeper?.look()
  await forget()
  set({ trouble: 'The invite to this shelf has changed. Ask for a new one.' })
}

/** Opens the shelf, showing this device's own copy while the real one is on its way. */
async function knock(invited?: string | null) {
  try {
    const answer = await letIn(invited)
    if (answer === 'no') return savedKey() ? await lockedOut() : set({ phase: 'connect' })
    // The very first visitor gets to put up the shelf.
    if (answer === 'nobody home' && !keeper) return set({ phase: 'welcome' })
  } catch (e) {
    // Can't be reached just now. Hold on to the invite until it can.
    if (invited && !savedKey()) saveKey(invited)
    home.key = savedKey()
    told.trouble(e as Trouble)
    if (!home.key) return void setTimeout(() => void knock(), 5000)
  }
  const k = keeper ?? open(null)
  k.adopt(await leftBehind())
  await k.look()
}

export async function startSync() {
  const look = async (again = false) => {
    if (!keeper || document.visibilityState !== 'visible') return
    keeper.adopt(await leftBehind())
    await keeper?.look(again)
  }
  setInterval(() => void look(), 20000)
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? void look() : void keeper?.send()))
  window.addEventListener('online', () => void keeper?.send().then(() => look(true)))
  // Changes are kept on the device until they are saved, unless it is too full to keep them.
  window.addEventListener('beforeunload', (e) => !safe && e.preventDefault())
  // An invite opened in a tab that already shows the site only changes the part after the #.
  window.addEventListener('hashchange', () => KEY_SHAPE.test(location.hash) && location.reload())

  // An invite carries its key after the #, which browsers never send along. It shouldn't stay in the address bar.
  const invited = location.hash.match(KEY_SHAPE)?.[0]
  if (location.hash) history.replaceState(null, '', location.pathname + location.search)
  const copy = await savedCopy()
  if (copy) {
    const k = open(copy)
    if (k.shelf) show(k.shelf)
  }
  await knock(invited)
}

/** Opens the shelf with a pasted invite. */
export async function connect(text: string) {
  const key = text.match(KEY_SHAPE)?.[0]
  if (!key) throw new Error('That isn’t an invite to this shelf. Copy the whole link.')
  if ((await letIn(key)) !== 'in') throw new Error('That invite doesn’t fit any more. Ask for a new one.')
  set({ trouble: null })
  const k = open(null)
  k.adopt(await leftBehind())
  await k.look()
  if (!k.ready) throw new Error(state.trouble ?? 'The shelf didn’t answer. Try again in a moment.')
}

export async function setUp(name: string, readers: Omit<Reader, 'id'>[], me: ReaderId) {
  hold = true
  try {
    if (!savedKey()) {
      useKey(
        await home.newKey().catch((e: unknown) => {
          throw e instanceof Trouble && e.kind === 'key' ? new Error('Someone has just put up a shelf here. If it wasn’t you, ask them for an invite.') : e
        }),
      )
    }
    const k = keeper ?? open(null)
    await k.look()
    // Someone else in the house may have got here first.
    if (!k.shelf) k.make({ do: 'setUp', name, readers })
    if (!(await keeper!.send())) {
      keeper!.forget()
      throw new Error(state.trouble ?? 'You’re offline. Setting up needs a connection.')
    }
    saveMe(me)
  } finally {
    hold = false
  }
  show(keeper!.shelf)
}

export function chooseMe(id: ReaderId) {
  saveMe(id)
  show(keeper!.shelf)
}

export async function signOut() {
  if (keeper?.pending.length && !(await keeper.send())) {
    throw new Error('Some changes on this device haven’t been saved yet. Sign out once you have a connection.')
  }
  await forget()
}

/** How the other reader gets in. The key sits after the #, which browsers never send along. */
export const inviteLink = () => `${location.origin}${location.pathname}#key=${home.key ?? ''}`
/** Shuts out every phone that came in with the old invite. */
export const changeInvite = async () => useKey(await home.newKey())
export const libbyTimeline = (url: string) => home.timeline(url)

/* ---------- Changing things ---------- */

/** Shows a change straight away and saves it in a moment. */
export function save<C extends Change>(change: C, urgent = true): Outcome<C> {
  if (!keeper) throw new Error('The shelf isn’t open.')
  hush = !urgent
  try {
    return keeper.make(change, urgent)
  } finally {
    hush = false
  }
}
const me = () => state.lib?.me ?? null

export const saveReading = (id: string, reader: ReaderId, fields: ReadingFields | null) => save({ do: 'reading', id, reader, fields })
export const setHome = (id: string, home: boolean) => save({ do: 'home', id, home })
export const addBook = (book: FoundBook, home: boolean, readBy: ReaderId[], card: string | null) =>
  save({ do: 'add', id: crypto.randomUUID(), at: Date.now(), by: me(), book, home, readBy, card })
export const setBorrowed = (id: string, card: string, yes: boolean) => save({ do: 'borrowed', id, card, yes })

export const saveCard = (card: Card) => save({ do: 'card', card })
/** Says which card it is. There may have been one by that name all along. */
export function newCard(name: string): string {
  const same = cardOf(name, state.lib!.cards)
  if (same) return same.id
  const card = { id: crypto.randomUUID(), name, colour: freeColour(state.lib!.cards) }
  saveCard(card)
  return card.id
}
/** The books remember the card, so putting it back puts it back everywhere. */
export function removeCard(card: Card) {
  saveCard({ ...card, gone: true })
  toast({ title: 'Library card taken away', text: card.name, action: { label: 'Put it back', run: () => saveCard(card) } })
}

/** Says whether the edit was one we could make. */
export function editBook(id: string, edit: Partial<Book>): boolean {
  if (edit.coverUrl && !safeCoverUrl(edit.coverUrl)) {
    complain(new Error('Covers can come from Open Library, Google Books, Amazon or Libby links.'))
    return false
  }
  save({ do: 'edit', id, edit })
  return true
}

/** Gives every book of a series the same colour. */
export const dressSeries = (set: SeriesSet, spine: string) => save({ do: 'dress', ids: set.ids, spine })

/** Says what kind of books these are. */
export const setGenre = (ids: string[], genre: string) => save({ do: 'genres', of: Object.fromEntries(ids.map((id) => [id, genre])), chosen: true })

/** Whoever has read the second to the fourth of a series has read the first. This says so, for the reader on this device who asked for it. */
export function countEarlier() {
  const [reader, file] = [state.lib?.readers.find((r) => r.id === me()), keeper?.shelf]
  if (!reader?.earlier || !file) return
  const ids = readBefore(file, reader.id)
  if (!ids.length) return
  save({ do: 'earlier', reader: reader.id, ids })
  const titles = ids.map((id) => file.books.find((b) => b.id === id)!.title)
  toast({
    title: ids.length === 1 ? 'Counted one more as read' : `Counted ${ids.length} more as read`,
    text: `${titles.slice(0, 2).join(', ')}${ids.length > 2 ? ` and ${ids.length - 2} more` : ''}. You’ve read a later book in the series.`,
    action: { label: 'Undo', run: () => ids.forEach((id) => saveReading(id, reader.id, null)) },
  })
}

export function removeBook(book: Book) {
  save({ do: 'remove', id: book.id, at: Date.now() })
  toast({ title: 'Taken off the shelf', text: book.title, action: { label: 'Put it back', run: () => save({ do: 'putBack', id: book.id }) } })
}

/** What bringing these in would do. It asks the same way as the import itself, so the two always agree. */
export const planned = (items: ImportItem[]) => planFor(keeper!.shelf!, items)
/** The same items, without the marks that were taken away here. */
export const asLeft = (items: ImportItem[]) => leaveUnmarked(keeper!.shelf!, items)

export function bringIn(items: ImportItem[], extra: { kuNow?: string[]; libbyUrl?: string; skipped?: string[] } = {}) {
  const id = crypto.randomUUID()
  return { counts: save({ do: 'import', id, at: Date.now(), by: me(), items, ...extra }), undo: () => save({ do: 'undoImport', id }) }
}

/** Adds the rest of a series in one go. Says how many books that was, and how to take it all back. */
export function addSeries(series: WholeSeries) {
  const id = crypto.randomUUID()
  const before = state.lib!
  const { added, back } = save({ do: 'series', id, at: Date.now(), by: me(), ...series })
  const undo = () => {
    save({ do: 'undoImport', id })
    for (const book of back) save({ do: 'remove', id: book, at: Date.now() })
    for (const h of series.have.filter((x) => x.mark)) {
      for (const r of series.readBy) saveReading(h.id, r, before.readings.find((x) => x.bookId === h.id && x.readerId === r) ?? null)
      if (series.home && !before.sources.some((s) => s.kind === 'home' && s.bookId === h.id)) setHome(h.id, false)
      if (series.card && !before.books.find((b) => b.id === h.id)?.cards?.includes(series.card)) setBorrowed(h.id, series.card, false)
    }
  }
  return { added: added + back.length, undo }
}

/* ---------- The shelf as the screen wants it ---------- */

export interface BookView extends Book {
  by: Partial<Record<ReaderId, Reading>>
  sources: Source[]
  /** The cards it was borrowed with, as far as they are still here. */
  lent: Card[]
  /** Both readers gave it four and a half hearts or more. */
  loved: boolean
  /** The matched set it is part of, once there is more than one book of its series here. */
  set?: SeriesSet | null
  /** How many pages it has, or probably has when nobody knows. */
  long?: number
}

export function toViews(lib: Library): BookView[] {
  const at = places(lib.books)
  const [sets, long] = [matchSets(lib.books, at), lengths(lib.books, at)]
  const views = new Map<string, BookView>(lib.books.map((b) => [b.id, { ...b, by: {}, sources: [], lent: lib.cards.filter((c) => b.cards?.includes(c.id)), loved: false, set: sets.get(b.id) ?? null, long: long.get(b.id) }]))
  for (const r of lib.readings) {
    const v = views.get(r.bookId)
    if (v) v.by[r.readerId] = r
  }
  for (const s of lib.sources) views.get(s.bookId)?.sources.push(s)
  for (const v of views.values()) v.loved = (v.by[1]?.rating ?? 0) >= 9 && (v.by[2]?.rating ?? 0) >= 9
  return [...views.values()]
}

export function useViews(): BookView[] {
  const lib = useStore((s) => s.lib)
  return useMemo(() => (lib ? toViews(lib) : []), [lib])
}
