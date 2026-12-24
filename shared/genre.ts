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

/** One shelf label from a long, messy list of library subjects. */
export function pickGenre(subjects: string[]): string | null {
  // Early subjects are the ones most people agreed on, so they get the first say.
  for (const slice of [subjects.slice(0, 6), subjects.slice(0, 40)]) {
    const text = slice.join(' | ')
    const hit = RULES.find(([, re]) => re.test(text))
    if (hit) return hit[0]
  }
  return /fiction|novel|literature/i.test(subjects.join(' | ')) ? 'Fiction' : null
}
