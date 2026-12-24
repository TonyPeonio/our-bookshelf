import { act, pack, sayChanges, unpack, type Change, type Outcome, type ShelfFile } from './file.ts'
import { Trouble, type Got } from './github.ts'

export const SHELF = 'shelf.json'
const SOON = 400
/** Covers and spine colours arrive one by one. Saving them together keeps the history short. */
const LATER = 20000
const RETRY = 15000

export interface Files {
  read(path: string, etag?: string | null): Promise<Got | 'same' | null>
  write(path: string, text: string, sha: string | null, message: string): Promise<{ sha: string } | 'moved'>
}
export interface Copy {
  text: string
  sha: string
}
export interface Told {
  /** The shelf changed, here or somewhere else. */
  shelf(file: ShelfFile | null): void
  /** `null` when all is well again. */
  trouble(t: Trouble | null): void
  /** What still has to be saved, to keep safe on this device. */
  waiting(changes: Change[]): void
  /** The newest copy that GitHub has too. */
  copy(c: Copy): void
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Keeps the shelf in step with the file on GitHub.
 * Changes show straight away and wait in line until they are saved. If the other reader saved first,
 * GitHub refuses, so we fetch their version, make our changes again on top of it, and save that.
 */
export class Keeper {
  private files: Files
  private told: Told
  /** What GitHub has, as far as we know. */
  private truth: ShelfFile | null = null
  private sha: string | null = null
  private etag: string | null = null
  private looked = false
  private changes: Change[] = []
  /** The truth with the waiting changes made on top. This is what the screen shows. */
  private view: ShelfFile | null = null
  private sending: Promise<boolean> | null = null
  private looking: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private due = Infinity

  constructor(files: Files, told: Told, copy?: Copy | null) {
    this.files = files
    this.told = told
    if (!copy) return
    this.truth = this.view = unpack(copy.text)
    this.sha = copy.sha
    this.looked = true
  }

  get shelf() {
    return this.view
  }
  /** Changes that aren't saved yet. */
  get pending(): readonly Change[] {
    return this.changes
  }
  /** Whether we know what's on the shelf, even if that is nothing. */
  get ready() {
    return this.looked
  }

  /** Makes a change. It shows at once and is saved in a moment, or a little later if it isn't urgent. */
  make<C extends Change>(change: C, urgent = true): Outcome<C> {
    const { file, out } = act(this.view, change)
    if (file === this.view) return out
    this.view = file
    this.changes.push(change)
    this.told.waiting(this.changes)
    this.told.shelf(file)
    this.plan(urgent ? SOON : LATER)
    return out
  }

  /** Takes on changes that an earlier visit didn't get to save. */
  adopt(changes: Change[]) {
    if (!changes.length) return
    this.changes.unshift(...changes)
    this.told.waiting(this.changes)
    if (this.looked) this.redraw()
    this.plan(SOON)
  }

  /** Sees whether the other reader saved anything. */
  look(): Promise<void> {
    if (this.sending) return Promise.resolve()
    this.looking ??= this.fetch(false)
      .then(() => this.told.trouble(null))
      .catch((e: unknown) => this.stumble(e))
      .finally(() => {
        this.looking = null
      })
    return this.looking
  }

  /** Saves everything that is waiting. Says whether it worked. */
  send(): Promise<boolean> {
    clearTimeout(this.timer)
    this.due = Infinity
    if (!this.changes.length) return Promise.resolve(true)
    this.sending ??= this.sendAll()
      .then(
        () => {
          this.told.trouble(null)
          return true
        },
        (e: unknown) => {
          this.stumble(e)
          return false
        },
      )
      .finally(() => {
        this.sending = null
      })
    return this.sending
  }

  stop() {
    clearTimeout(this.timer)
  }

  /** Gives up on everything that isn't saved. */
  forget() {
    this.stop()
    this.due = Infinity
    this.changes = []
    this.told.waiting(this.changes)
    this.redraw()
  }

  private plan(ms: number) {
    const at = Date.now() + ms
    if (at >= this.due) return
    this.due = at
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.send(), ms)
  }

  private stumble(e: unknown) {
    const t = e instanceof Trouble ? e : new Trouble('busy', e instanceof Error ? e.message : 'Something went wrong. We’ll try again soon.')
    this.told.trouble(t)
    if (this.changes.length && (t.kind === 'offline' || t.kind === 'busy')) this.plan(RETRY)
  }

  private redraw() {
    this.view = this.changes.reduce((f, c) => act(f, c).file, this.truth)
    this.told.shelf(this.view)
  }

  private async fetch(mustBeNew: boolean) {
    const got = await this.files.read(SHELF, mustBeNew ? null : this.etag)
    const first = !this.looked
    this.looked = true
    if (got === 'same') return
    if (!got) {
      if (this.truth) throw new Trouble('missing', 'The saved shelf can’t be found on GitHub. What you see here is this device’s copy.')
      if (first) this.redraw()
      return
    }
    if (got.sha === this.sha) {
      this.etag = got.etag
      return
    }
    const file = unpack(got.text)
    // Right after a save, GitHub sometimes still hands out the version before it.
    if (!mustBeNew && this.truth && file.rev < this.truth.rev) return
    this.truth = file
    this.sha = got.sha
    this.etag = got.etag
    this.told.copy(got)
    this.redraw()
  }

  private async sendAll() {
    await this.looking
    if (!this.looked) await this.fetch(true)
    for (let tries = 0; this.changes.length; ) {
      const batch = [...this.changes]
      const next = batch.reduce((f, c) => act(f, c).file, this.truth)
      if (next && next !== this.truth) {
        const file = { ...next, rev: (this.truth?.rev ?? 0) + 1 }
        const text = pack(file)
        const saved = await this.files.write(SHELF, text, this.sha, sayChanges(batch))
        if (saved === 'moved') {
          if (++tries > 8) throw new Trouble('busy', 'You’re both changing things at once. We’ll try again in a moment.')
          await pause(120 * tries + Math.random() * 200)
          await this.fetch(true)
          continue
        }
        this.truth = file
        this.sha = saved.sha
        this.etag = null
        this.told.copy({ text, sha: saved.sha })
      }
      tries = 0
      this.changes.splice(0, batch.length)
      this.told.waiting(this.changes)
      this.redraw()
    }
  }
}
