import { useMemo, useSyncExternalStore } from 'react'
import type { Book, Library, Reader, ReaderId, Reading, ReadingFields, Source } from '../shared/types.ts'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError("You're offline. You can look at the shelf, but changes need a connection.", 0)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? 'Something went wrong. Try again in a moment.', res.status)
  return data as T
}

export interface Toast {
  id: number
  title: string
  text?: string
  charm?: Reader['charm']
  action?: { label: string; run: () => void }
}

interface State {
  phase: 'loading' | 'welcome' | 'join' | 'choose' | 'ready'
  lib: Library | null
  offline: boolean
  toasts: Toast[]
}

let state: State = { phase: 'loading', lib: null, offline: false, toasts: [] }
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

const SAVED = '/saved-library'
const savedShelf = async () => (typeof caches === 'undefined' ? null : caches.open('shelf-data'))

let etag = ''
let running: Promise<void> | null = null

/** What the server last said, and the changes made here that it hasn't confirmed yet. The screen shows both together. */
let truth: Library | null = null
const unsaved = new Set<{ edit: (lib: Library) => Library }>()
const withUnsaved = () => truth && [...unsaved].reduce((lib, u) => u.edit(lib), truth)

/** Fetches the shelf if it changed. Calls that overlap share one request. */
export function refresh(): Promise<void> {
  running ??= load().finally(() => {
    running = null
  })
  return running
}

async function load() {
  let res: Response
  try {
    res = await fetch('/api/library', { headers: etag ? { 'if-none-match': etag } : {} })
  } catch {
    if (!state.lib) {
      const saved = await (await savedShelf())?.match(SAVED)
      if (saved) {
        truth = (await saved.json()) as Library
        set({ lib: withUnsaved(), phase: 'ready' })
      }
    }
    set({ offline: true })
    return
  }
  if (res.status === 304) {
    if (state.offline) set({ offline: false })
    return
  }
  if (res.status === 401) {
    etag = ''
    truth = null
    unsaved.clear()
    await (await savedShelf())?.delete(SAVED)
    const hello = await api<{ setUp: boolean }>('GET', '/hello')
    set({ phase: hello.setUp ? 'join' : 'welcome', lib: null, offline: false })
    return
  }
  if (!res.ok) {
    set({ offline: true })
    return
  }
  etag = res.headers.get('etag') ?? ''
  const copy = res.clone()
  truth = (await res.json()) as Library
  set({ lib: withUnsaved(), phase: truth.me ? 'ready' : 'choose', offline: false })
  void savedShelf()
    .then((c) => c?.put(SAVED, copy))
    .catch(() => {})
}

export function startSync() {
  void refresh()
  const look = () => document.visibilityState === 'visible' && state.phase === 'ready' && void refresh()
  setInterval(look, 20000)
  document.addEventListener('visibilitychange', look)
  window.addEventListener('online', look)
  // Closing the tab in the second before a change is saved would lose it.
  window.addEventListener('beforeunload', (e) => unsaved.size && e.preventDefault())
}

let lastSent: Promise<unknown> = Promise.resolve()

/** Shows a change straight away, sends it after any earlier ones, and goes back to the truth if it didn't take. */
async function change(edit: (lib: Library) => Library, send: () => Promise<unknown>): Promise<boolean> {
  const mine = { edit }
  unsaved.add(mine)
  set({ lib: withUnsaved() })
  let ok = true
  const sent = lastSent.then(send)
  lastSent = sent.catch(() => {})
  try {
    await sent
    // Only news that left the server after this change can be trusted to include it.
    await running
    await refresh()
  } catch (e) {
    ok = false
    complain(e)
  }
  unsaved.delete(mine)
  set({ lib: withUnsaved() })
  return ok
}

export function saveReading(bookId: string, readerId: ReaderId, r: ReadingFields | null) {
  return change(
    (lib) => ({
      ...lib,
      readings: [
        ...lib.readings.filter((x) => !(x.bookId === bookId && x.readerId === readerId)),
        ...(r ? [{ bookId, readerId, ...r }] : []),
      ],
    }),
    () => (r ? api('PUT', `/books/${bookId}/readings/${readerId}`, r) : api('DELETE', `/books/${bookId}/readings/${readerId}`)),
  )
}

export const editBook = (id: string, edit: Partial<Book>) =>
  change(
    (lib) => ({ ...lib, books: lib.books.map((b) => (b.id === id ? { ...b, ...edit } : b)) }),
    () => api('PATCH', `/books/${id}`, edit),
  )

export const setHome = (id: string, home: boolean) =>
  change(
    (lib) => ({
      ...lib,
      sources: [
        ...lib.sources.filter((s) => !(s.kind === 'home' && s.bookId === id)),
        ...(home ? [{ kind: 'home' as const, externalId: id, bookId: id, url: null, format: null, current: true, dueOn: null, seen: null }] : []),
      ],
    }),
    () => api(home ? 'PUT' : 'DELETE', `/books/${id}/home`),
  )

export async function removeBook(book: Book) {
  const ok = await change(
    (lib) => ({ ...lib, books: lib.books.filter((b) => b.id !== book.id) }),
    () => api('DELETE', `/books/${book.id}`),
  )
  if (!ok) return
  toast({
    title: 'Taken off the shelf',
    text: book.title,
    action: { label: 'Put it back', run: () => void change((l) => l, () => api('POST', `/books/${book.id}/restore`)) },
  })
}

/* ---------- The shelf as the screen wants it ---------- */

export interface BookView extends Book {
  by: Partial<Record<ReaderId, Reading>>
  sources: Source[]
  /** Both readers gave it four and a half hearts or more. */
  loved: boolean
}

export function toViews(lib: Library): BookView[] {
  const views = new Map<string, BookView>(lib.books.map((b) => [b.id, { ...b, by: {}, sources: [], loved: false }]))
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
