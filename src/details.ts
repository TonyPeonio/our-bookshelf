import { useEffect, useState } from 'react'
import { hash } from '../shared/match.ts'
import type { Book } from '../shared/types.ts'
import { firstAuthor } from './home/authors.ts'
import { coverSrc, readable } from './home/covers.ts'
import { saveAsked, savedAsked } from './home/drawer.ts'
import { findDetails } from './home/lookup.ts'
import { ownGenres } from './home/own.ts'
import { askEditions, nameSeries, ownSeries, pickSeries, unplaced } from './home/series.ts'
import { clothFromPixels } from './shelf/palette.ts'
import { countEarlier, getLibrary, save, useStore } from './store.ts'

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const tried = new Set<string>()

/** When looking things up last got better. What wasn't found before that is worth asking for once more. */
const BETTER = Date.UTC(2026, 11, 25, 2)
const needsDetails = (b: Book) => (b.lookedUpAt ?? 0) < BETTER && (!b.coverUrl || !b.pages) && !tried.has('d' + b.id)
const needsColour = (b: Book) => !!b.coverUrl && readable(b.coverUrl) && !b.spine && !tried.has('c' + b.id)

async function colourOf(b: Book): Promise<string | null> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = coverSrc(b.coverUrl)!
  try {
    await img.decode()
  } catch {
    return null
  }
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 48
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0, 32, 48)
  return clothFromPixels(g.getImageData(0, 0, 32, 48).data)
}

let busy = false

/**
 * Quietly finds covers and page counts for books that arrived with only a name,
 * and dyes each spine to match its cover. Two at a time, to be polite to Open Library.
 */
async function tidy(say: (left: number) => void) {
  if (busy) return
  busy = true
  const next = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return undefined
    const waiting = (getLibrary()?.books ?? []).filter((b) => needsColour(b) || needsDetails(b))
    say(waiting.length)
    return waiting.find(needsColour) ?? waiting[0]
  }
  const worker = async () => {
    for (let b = next(); b; b = next()) {
      if (needsColour(b)) {
        tried.add('c' + b.id)
        const spine = await colourOf(b)
        if (spine) save({ do: 'edit', id: b.id, edit: { spine } }, false)
      } else {
        tried.add('d' + b.id)
        const more = await findDetails(b)
        // No answer at all is not the same as "never heard of it". Leave that one for another day.
        if (more !== undefined) save({ do: 'found', id: b.id, at: Date.now(), more }, false)
        await pause(500)
      }
    }
  }
  try {
    await Promise.all([worker(), worker()])
  } finally {
    busy = false
    say(0)
  }
}

/* ---------- Which series they are in, so that they can stand together ---------- */

const AUTHORS_AT_ONCE = 20
const askedAs = (b: Book) => hash(b.title + '\n' + b.authors).toString(36)
let asked: Set<string> | null = null
let naming = false
let restUntil = 0

const unnamed = () => {
  asked ??= savedAsked()
  return (getLibrary()?.books ?? []).filter((b) => unplaced(b) && firstAuthor(b.authors) && !asked!.has(askedAs(b)))
}
const away = () => document.visibilityState !== 'visible' || !navigator.onLine

/** First everything by the same authors at once, and then one by one the books that nobody knew. */
async function nameThem(say: (left: number) => void) {
  naming = true
  try {
    for (let books = unnamed(); books.length; books = unnamed()) {
      say(books.length)
      if (away()) return
      const authors = [...new Set(books.map((b) => firstAuthor(b.authors)))].slice(0, AUTHORS_AT_ONCE)
      const these = books.filter((b) => authors.includes(firstAuthor(b.authors)))
      const answer = await nameSeries(authors, getLibrary()?.books ?? [])
      // Signed out while they were looking.
      if (!getLibrary()) return
      if (!answer?.sure) restUntil = Date.now() + 10 * 60000
      if (answer && Object.keys(answer.of).length) save({ do: 'inSeries', of: answer.of }, false)
      if (!answer?.sure) return
      for (const { id } of these) {
        // It can have been named meanwhile, by hand or by its neighbour.
        const b = getLibrary()?.books.find((x) => x.id === id)
        if (b && unplaced(b)) {
          if (away()) return
          const said = await askEditions(b)
          const lib = getLibrary()
          if (!lib) return
          if (!said) return void (restUntil = Date.now() + 10 * 60000)
          const of = pickSeries(b, said, lib.books)
          if (Object.keys(of).length) save({ do: 'inSeries', of }, false)
          await pause(600)
        }
        if (b) asked!.add(askedAs(b))
        saveAsked(asked!)
        say(unnamed().length)
      }
      await pause(1000)
    }
  } finally {
    naming = false
    say(0)
  }
}

/** Quietly finds out which series books belong to, for the ones that don't say. Tells how many are left to look up. */
export function useSeriesNames(): number {
  const [left, setLeft] = useState(0)
  const books = useStore((s) => s.lib?.books)
  const offline = useStore((s) => s.offline)
  const [round, setRound] = useState(0)
  // It stops when nobody is looking or nobody answers, and picks up again from there.
  useEffect(() => {
    const again = () => void (document.visibilityState === 'visible' && setRound((n) => n + 1))
    const timer = setInterval(again, 5 * 60000)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [])
  useEffect(() => {
    if (!books?.some(unplaced)) return
    const timer = setTimeout(() => {
      // Most titles say it themselves, one way or another.
      const of = ownSeries(getLibrary()?.books ?? [])
      if (Object.keys(of).length) save({ do: 'inSeries', of }, false)
      else if (!offline && !naming && Date.now() >= restUntil && unnamed().length) void nameThem(setLeft)
    }, 500)
    return () => clearTimeout(timer)
  }, [books, offline, round])
  return left
}

/** Fills in what the shelf can tell by itself: genres, and the books someone must have read before a later one. */
export function useOwnSense() {
  const lib = useStore((s) => s.lib)
  useEffect(() => {
    const timer = setTimeout(() => {
      const of = ownGenres(getLibrary()?.books ?? [])
      if (Object.keys(of).length) save({ do: 'genres', of }, false)
      countEarlier()
    }, 900)
    return () => clearTimeout(timer)
  }, [lib?.books, lib?.readings, lib?.readers])
}

export function useTidying(): number {
  const [left, setLeft] = useState(0)
  const books = useStore((s) => s.lib?.books)
  const offline = useStore((s) => s.offline)
  useEffect(() => {
    if (offline || !books?.some((b) => needsColour(b) || needsDetails(b))) return
    const timer = setTimeout(() => void tidy(setLeft), 600)
    return () => clearTimeout(timer)
  }, [books, offline])
  return left
}
