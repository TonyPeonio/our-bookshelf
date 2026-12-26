import { plain } from './match.ts'

/** The genres to choose from. A reader can always use a word of their own instead. */
export const GENRES = {
  Stories: [
    'Fantasy', 'LitRPG', 'Science fiction', 'Dystopian', 'Horror', 'Mystery & thrillers', 'Espionage', 'Romance', 'Contemporary fiction',
    'Historical fiction', 'Greek mythology', 'Classics', 'Young adult', "Children's", 'Graphic novels', 'Poetry', 'Fiction',
  ],
  'True things': ['Memoir & biography', 'History', 'Science', 'Nature', 'Social sciences', 'Mind & self', 'Study & how-to', 'Cooking', 'Non-fiction'],
}
const ALSO: Record<string, string[]> = {
  LitRPG: ['lit rpg', 'gamelit', 'game lit'],
  'Science fiction': ['sci fi', 'scifi', 'sf'],
  Dystopian: ['dystopia', 'dystopian fiction'],
  'Mystery & thrillers': ['mystery', 'mysteries', 'thriller', 'thrillers', 'mystery thriller', 'mystery and thriller', 'crime', 'suspense'],
  Espionage: ['spy', 'spies', 'spy stories', 'spy thriller', 'spy fiction'],
  'Contemporary fiction': ['contemporary'],
  'Historical fiction': ['historical'],
  'Greek mythology': ['greek myths'],
  Classics: ['classic', 'classic literature'],
  'Young adult': ['ya', 'young adult fiction'],
  "Children's": ['children', 'kids', 'childrens books', 'childrens fiction'],
  'Graphic novels': ['graphic novel', 'comics', 'comic', 'manga'],
  Fiction: ['literary fiction', 'general fiction'],
  'Memoir & biography': ['memoir', 'memoirs', 'biography', 'biographies', 'autobiography', 'biography memoir', 'biography and memoir'],
  'Social sciences': ['social science'],
  'Mind & self': ['self help', 'selfhelp', 'personal growth'],
  'Study & how-to': ['how to', 'study guide', 'study guides'],
  Cooking: ['cookbook', 'cookbooks', 'cookery'],
  'Non-fiction': ['nonfiction'],
}
const KNOWN = new Map([
  ...Object.values(GENRES).flat().map((g) => [plain(g), g] as const),
  ...Object.entries(ALSO).flatMap(([g, words]) => words.map((w) => [w, g] as const)),
])

/** The genre on our list that these words mean, if there is one. */
export const knownGenre = (said: string): string | null => KNOWN.get(plain(said)) ?? null
/** "Young Adult" and "YA" are both Young adult. A word that isn't on the list stays as it is. */
export const tidyGenre = (said: string | null | undefined): string | null => (said ? (knownGenre(said) ?? said.trim()) : null)

const TITLES: [string, RegExp][] = [
  ['LitRPG', /\blit-?\s?rpg\b|\bgamelit\b/i],
  ['Graphic novels', /\bgraphic novel\b/i],
  ['Science fiction', /\bspace opera\b|\bscience fiction\b|\bsci-?fi\b/i],
  ['Fantasy', /\b(epic|progression|cozy|cosy|portal|urban|dark|romantic|cultivation) fantasy\b|\bromantasy\b/i],
  ['Memoir & biography', /[:(]\s*a memoir\b/i],
  ['Cooking', /\bcookbook\b/i],
]
/** Some titles say what they are: "Goblin Accountant: A LitRPG Adventure". */
export const genreInTitle = (title: string): string | null => TITLES.find(([, re]) => re.test(title))?.[0] ?? null

const RULES: [string, RegExp][] = [
  ['LitRPG', /\blit-?rpg|gamelit/i],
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
