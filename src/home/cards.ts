import { hash, plain } from '../../shared/match.ts'
import type { Card } from '../../shared/types.ts'

/** Cloths that are easy to tell apart, for the strip along the top of a card. */
export const CARD_COLOURS = ['lagoon', 'barn', 'honey', 'heather', 'moss', 'sky', 'clay', 'navy', 'rose', 'stone']

/** The colour that the fewest cards have. */
export const freeColour = (cards: Card[]): string => {
  const used = (colour: string) => cards.filter((c) => !c.gone && c.colour === colour).length
  return CARD_COLOURS.reduce((best, c) => (used(c) < used(best) ? c : best))
}

/** Always the same for the same library, so its card is found again after it was given another name. */
const libraryId = (library: string) => 'lib-' + hash(plain(library)).toString(36)

/** The card a library goes by here. One that was taken away stays away. */
export const cardOf = (library: string, cards: Card[]): Card | undefined => {
  const same = cards.filter((c) => c.id === libraryId(library) || plain(c.name) === plain(library))
  return same.find((c) => !c.gone) ?? same.find((c) => c.id === libraryId(library))
}

export const libraryCard = (library: string, cards: Card[], importId: string): Card =>
  ({ id: libraryId(library), name: library.trim().slice(0, 60), colour: freeColour(cards), importId })
