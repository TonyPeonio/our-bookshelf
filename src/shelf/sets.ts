import { groupBy, mostCommon } from '../../shared/lists.ts'
import { hash } from '../../shared/match.ts'
import type { Book } from '../../shared/types.ts'
import { apart, CLOTHS } from './palette.ts'
import { inOrder, places } from './together.ts'

/* The books of a series are dressed alike, the way a matched set is: one cloth, one lettering, one height, and a number on each. */

export interface SeriesSet {
  cloth: string
  /** Decides the lettering and the height. */
  look: number
  ids: string[]
}

const NAMES = Object.keys(CLOTHS)
/** Closer than this, two cloths are easily taken for one another. */
const ALIKE = 0.14

/** The cloth nearest to the one wished for that isn't much in use yet, and isn't like any in \`beside\`. */
function pick(wish: string, used: string[], beside: string[]): string {
  const near = (c: string, others: string[]) => others.reduce((sum, u) => sum + Math.max(0, 1 - apart(c, u) / ALIKE), 0)
  const cost = (c: string) => apart(c, wish) + 0.3 * near(c, used) + 5 * near(c, beside)
  return NAMES.map((c) => ({ c, cost: cost(c) })).reduce((a, b) => (b.cost < a.cost ? b : a)).c
}

/** Which set each book is in, by its id. It takes two to make a set. */
export function matchSets(books: Book[]): Map<string, SeriesSet> {
  const at = places(books)
  const series = [...groupBy(books.filter((b) => at.get(b.id)!.series), (b) => at.get(b.id)!.series)]
    .filter(([, own]) => own.length > 1)
    .map(([key, own]) => ({
      key, own, author: at.get(own[0].id)!.author,
      chosen: mostCommon(own.flatMap((b) => (b.seriesSpine && CLOTHS[b.seriesSpine] ? b.seriesSpine : []))),
      // Mostly the colour of their covers, so the set still looks like the books.
      wish: mostCommon(own.flatMap((b) => (b.spine && CLOTHS[b.spine] ? b.spine : []))) ?? NAMES[hash(key) % NAMES.length],
      since: own.map((b) => b.addedAt).sort((a, b) => a - b)[1],
    }))
    // What a reader chose comes first. After that the oldest, so a new series doesn't change the colour of the ones before it.
    .sort((a, b) => Number(!!b.chosen) - Number(!!a.chosen) || a.since - b.since || inOrder(a.key, b.key))

  const out = new Map<string, SeriesSet>()
  const used: { cloth: string; author: string }[] = []
  for (const { key, own, author, chosen, wish } of series) {
    // Series by one author stand side by side, so those have to be told apart first of all.
    const cloth = chosen ?? pick(wish, used.map((u) => u.cloth), used.filter((u) => u.author === author).map((u) => u.cloth))
    used.push({ cloth, author })
    const set: SeriesSet = { cloth, look: hash(key), ids: own.map((b) => b.id) }
    for (const b of own) out.set(b.id, set)
  }
  return out
}
