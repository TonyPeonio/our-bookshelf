const RULES: [string, RegExp][] = [
  ['Graphic novels', /graphic novel|comic|manga/i],
  ['Poetry', /\bpoetry|\bpoems/i],
  ['Cooking', /cook(ing|ery|books?)|recipes|baking/i],
  ['Fantasy', /fantasy|\bmagic\b|wizards|dragons|fairy tales/i],
  ['Science fiction', /science fiction|sci-fi|dystopia|space opera/i],
  ['Horror', /horror|ghost stories|vampires/i],
  ['Mystery & thrillers', /myster|thriller|detective|crime|suspense/i],
  ['Romance', /romance|love stories/i],
  ['Historical fiction', /historical fiction|fiction, historical/i],
  ['Young adult', /young adult/i],
  ["Children's", /children's|juvenile|picture books/i],
  ['Memoir & biography', /biograph|memoir/i],
  ['Mind & self', /self-help|psychology|mindfulness|personal growth/i],
  ['Nature', /\bnature\b|gardening|animals|birds|ecology/i],
  ['Science', /\bscience\b|physics|biology|mathematics/i],
  ['History', /\bhistory\b/i],
]

/** Labels for books of facts. A story can touch on psychology or history without being about them. */
const FACTS = new Set(['Memoir & biography', 'Mind & self', 'Nature', 'Science', 'History'])
const STORY = /(?<!non[- ])\bfiction\b|\bnovels?\b/i

/** One shelf label from a long, messy list of library subjects. */
export function pickGenre(subjects: string[]): string | null {
  const story = STORY.test(subjects.slice(0, 12).join(' | '))
  const rules = story ? RULES.filter(([name]) => !FACTS.has(name)) : RULES
  // Early subjects are the ones most people agreed on, so they get the first say. Far down the list they are often wrong.
  const first = (list: typeof RULES, most: number) => list.find(([, re]) => re.test(subjects.slice(0, most).join(' | ')))?.[0]
  const hit = first(rules, 6) ?? first(rules, 20) ?? (story ? undefined : first(RULES.filter(([name]) => FACTS.has(name)), 40))
  if (hit) return hit
  return /fiction|novel|literature/i.test(subjects.join(' | ')) ? 'Fiction' : null
}
