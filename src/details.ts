import { useEffect, useState } from 'react'
import type { Book } from '../shared/types.ts'
import { coverSrc } from './shelf/Cover.tsx'
import { clothFromPixels } from './shelf/palette.ts'
import { api, getLibrary, refresh, useStore } from './store.ts'

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const tried = new Set<string>()

const needsDetails = (b: Book) => !b.lookedUpAt && (!b.coverUrl || !b.pages) && !tried.has('d' + b.id)
const needsColour = (b: Book) => !!b.coverUrl && !b.spine && !tried.has('c' + b.id)

async function colourOf(b: Book): Promise<string | null> {
  const img = new Image()
  img.src = coverSrc(b)!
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
  let done = 0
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
        if (spine) await api('PATCH', `/books/${b.id}`, { spine }).catch(() => {})
      } else {
        tried.add('d' + b.id)
        await api('POST', `/books/${b.id}/details`).catch(() => {})
        await pause(500)
      }
      // Reloading the shelf for every single book would be a lot of reloading.
      if (++done % 8 === 0) await refresh()
    }
  }
  try {
    await Promise.all([worker(), worker()])
    if (done) await refresh()
  } finally {
    busy = false
    say(0)
  }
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
