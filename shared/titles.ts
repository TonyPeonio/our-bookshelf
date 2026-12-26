/** What a title says about the series the book is in. */
export interface Told {
  series: string
  seriesNo: string | null
  /** The other way to read it: "Lantern Road: Ember Falls, Book 2" has the series in front. */
  or?: string
}

const ONES = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')
const FIRSTS = 'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'.split(' ')
const ROMAN = 'I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX'.split(' ')

const NUMBER = `(\\d{1,3}(?:\\.\\d{1,2})?|${ONES.join('|')}|[IVX]+)`
const MARK = `(?:#\\s*|(?:book|bk\\.?|volume|vol\\.?)\\s*#?\\s*)${NUMBER}`
/** "Book 2 of 5". */
const ALL_OF_IT = '(?:\\s+of\\s+\\d+)?'
const NAME_THEN_NUMBER = new RegExp(`^(.*?)[\\s,.:–—-]*(?<![\\p{L}\\p{N}])${MARK}${ALL_OF_IT}$`, 'iu')
const NUMBER_OF_NAME = new RegExp(`^(?:.+?,\\s*)?(?:being\\s+)?(?:the\\s+)?(?:${MARK}|(${FIRSTS.join('|')})\\s+(?:book|novel|volume|instal?lment))\\s+(?:of|in|from)\\s+(.*\\p{L}.*)$`, 'iu')
/** In brackets a number on its own is enough: "(The Lantern Road, 2)". */
const NAME_AND_NUMBER = /^(.*\p{L}.*?)[\s,]+#?(\d{1,2}(?:\.\d{1,2})?)$/u
const CALLED_SERIES = /^(.*\p{L}.*?)\s+(series|saga|trilogy|duology|duet|quartet|cycle)$/iu
/** "Books 1-3" is several books bound as one. */
const SEVERAL = /^(.*?)[\s,]*(?<![\p{L}\p{N}])(?:books?|bks?\.?|volumes?|vols?\.?|#)\s*\d+\s*(?:-|–|to|&|and|,)\s*#?\d+$/iu
/** Between the parts of a title. */
const BETWEEN = /\s*[:;|]\s+|\s+[-–]\s+|\s*—\s*/

/** What a book is, rather than what it is called: "A Small Town Romance", "A LitRPG Adventure". */
const KINDS = 'adventure|novel|romance|romantasy|thriller|mystery|fantasy|story|stories|tale|tales|novella|saga|memoir|comedy|epic|litrpg|gamelit|suspense|fiction|retelling|series|book|horror|western|whodunnit|whodunit|drama|serial|progression'
const ABOUT =
  'absolutely|completely|totally|utterly|unputdownable|addictive|unforgettable|emotional|twisty|romantic|dark|cozy|cosy|psychological|historical|paranormal|urban|contemporary|small|town|smalltown|enemies|lovers|friends|brothers|best|friend|fake|dating|marriage|arranged|of|convenience|grumpy|sunshine|mafia|billionaire|boss|office|workplace|sports|hockey|football|baseball|college|high|school|bully|reverse|harem|why|choose|new|adult|young|ya|cultivation|xianxia|isekai|apocalypse|apocalyptic|dystopian|post|science|sci|fi|scifi|space|opera|military|superhero|supernatural|vampire|werewolf|wolf|shifter|fae|fairy|fairytale|witch|witchy|magic|academy|medieval|regency|victorian|gothic|crime|detective|police|procedural|murder|legal|spy|christmas|holiday|halloween|beach|summer|winter|steamy|sweet|clean|spicy|slow|burn|second|chance|age|gap|forbidden|single|dad|humorous|funny|comic|love|gripping|heartwarming|short|standalone|stunning|action|cowboy|alien|monster|omegaverse|lgbtq|gay|queer|lesbian|sapphic|mm|mf|m|f|fantastical|magical|portal|dungeon|core|tower|survival|time|travel|loop|kingdom|building|base|crafting|system|full|length|complete|and|the|a|an|to|in|with|for|on'
const kind = new RegExp(`^(?:${KINDS})$`, 'i')
const about = new RegExp(`^(?:${KINDS}|${ABOUT})$`, 'i')
const wordsOf = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** Says what sort of book it is, and not which series. */
const describes = (s: string) => {
  const words = wordsOf(s)
  return !words.length || (words.every((w) => about.test(w)) && (/^an?\s/i.test(s) || kind.test(words.at(-1)!)))
}
/** A copy of the book, and not another book. */
const COPY = /\b(edition|editie|unabridged|abridged|kindle|e-?book|audiobook|hardcover|paperback|illustrated|reissue|reprint|translated|german|french|spanish|box(ed)? ?set|omnibus|collection|complete)\b/i
function numberOf(said: string): string | null {
  if (/^\d/.test(said)) return said.replace(/^0+(?=\d)/, '')
  const word = ONES.indexOf(said.toLowerCase())
  if (word >= 0) return String(word + 1)
  // "Book V" is the fifth one, and "book i" is somebody's typing.
  const roman = ROMAN.indexOf(said)
  return roman < 0 ? null : String(roman + 1)
}

/** "the Lantern Road Series" is The Lantern Road. */
function nameOf(said: string): string | null {
  const name = said
    .replace(/\s+/g, ' ').replace(/^[\s,.:;–—"“”-]+|[\s,.:;–—"“”-]+$/g, '')
    .replace(/,?\s+part\s+(?:\d+|[ivx]+|one|two|three)$/i, '')
    .replace(/\s+(?:book\s+)?series$/i, '')
    .replace(/^an?\s+(.+?)\s+(?:novel|novella|mystery|thriller|romance|story|adventure|book)$/i, '$1')
    .replace(/^the\s/, 'The ')
    .replace(/^[^\p{Ll}]*\s[^\p{Ll}]*$/u, (all) => all.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()))
  if (!/\p{L}/u.test(name) || describes(name) || COPY.test(name) || /^(the|book|volume|vol|part|season|episode)$/i.test(name)) return null
  return name
}

interface Found {
  /** Null when only a number is given, so the name has to be somewhere near. */
  series: string | null
  seriesNo: string | null
}

/** One part of a title, between colons or in brackets. */
function read(part: string, { inBrackets = false, alone = false } = {}): Found | null {
  const set = part.match(SEVERAL)
  if (set) return { series: nameOf(set[1]), seriesNo: null }
  const of = part.match(NUMBER_OF_NAME)
  // "The First Book of Calamity Leek" is a title.
  if (of && !(alone && of[2] && !CALLED_SERIES.test(of[3]))) {
    const seriesNo = of[1] ? numberOf(of[1]) : String(FIRSTS.indexOf(of[2].toLowerCase()) + 1)
    const series = nameOf(of[3].replace(/^the\s+(?=.*\s(?:series|trilogy|saga|duology|duet|quartet|cycle)$)/i, ''))
    if (seriesNo && series) return { series, seriesNo }
  }
  const m = part.match(NAME_THEN_NUMBER) ?? (inBrackets ? part.match(NAME_AND_NUMBER) : null)
  const seriesNo = m && numberOf(m[2])
  // "Ember Falls, The Lantern Road Book 2" has the title in front.
  if (m && seriesNo) return { series: nameOf((!inBrackets && m[1].match(/,\s+(The\s.+)$/)?.[1]) || m[1]), seriesNo }
  const called = inBrackets ? part.match(CALLED_SERIES) : null
  if (!called || kind.test(wordsOf(called[1]).at(-1)!)) return null
  const series = nameOf(called[2].toLowerCase() === 'series' ? called[1] : part)
  return series ? { series, seriesNo: null } : null
}

const bareName = (s: string) => wordsOf(s.toLowerCase()).filter((w) => !/^(the|a|an|series|saga)$/.test(w)).join(' ')

/**
 * The number, when nothing else tells a book from the rest of its series: "Ember Falls (Book 2)", or "The Lantern Road"
 * that is the second of The Lantern Road. "Ember Falls (The Lantern Road Book 2)" has a title of its own, so its number doesn't matter.
 */
export function volumeOf(raw: string, series?: string | null, seriesNo?: string | null): string | null {
  const whole = raw.replace(/\s+/g, ' ').trim()
  const [, before, inside] = whole.match(/^(.+?)\s*[([]([^()[\]]+)[)\]]$/) ?? []
  const said = inside?.trim().match(NAME_THEN_NUMBER)
  const no = said ? numberOf(said[2]) : seriesNo
  const name = said ? said[1].trim() : (series ?? '')
  if (!no || (!said && !name)) return null
  if (said && describes(name)) return no
  const own = (said ? before : whole).split(BETWEEN).filter((part) => !describes(part)).join(' ')
  return bareName(own) === bareName(name) ? no : null
}

/** The series has the title's own name: "Ember Falls 2 (Book 2)". */
const ownName = (title: string, no: string | null) => nameOf(no ? title.replace(new RegExp(`[\\s,]+#?${no.replace('.', '\\.')}$`), '') : title)
const BRACKETS = /\s*[([]([^()[\]]+)[)\]]/g
const SOUNDS_LIKE_ONE = /\b(chronicles?|series|saga|trilogy|cycle|duology|duet|quartet|files|diaries|adventures of)\b/i

/** Reads the series out of a title, wherever it says so: "Ember Falls: The Lantern Road Book 2", "The Lantern Road, Vol. 2". */
export function readTitle(raw: string): Told | null {
  const whole = raw.replace(/\s+/g, ' ').trim()
  const outside = whole.replace(BRACKETS, '').replace(/[\s:;,|–—-]+$/, '')
  if (!outside) return null

  // Brackets first, the last ones before the others. "(English Edition)" says nothing.
  for (const [, inside] of [...whole.matchAll(BRACKETS)].reverse()) {
    const found = read(inside.trim(), { inBrackets: true }) ?? read(inside.split(BETWEEN)[0].trim(), { inBrackets: true })
    // "Goblin Accountant (A LitRPG Adventure, Book 2)" is about the title itself.
    const series = found && (found.series ?? ownName(outside.split(BETWEEN)[0], found.seriesNo))
    if (!series) continue
    // "Venture (The Crystal Series) Book Two"
    const seriesNo = found.seriesNo ?? (read(outside, { alone: true })?.seriesNo || null)
    return { series, seriesNo }
  }

  const parts = outside.split(BETWEEN).filter(Boolean)
  for (let i = parts.length - 1; i >= 0; i--) {
    const found = read(parts[i], { alone: parts.length === 1 })
    if (!found) continue
    // "The Lantern Road: Book 2", and "The Lantern Road: A LitRPG Adventure, Book 2".
    const near = parts.findLast((p, n) => n < i && !describes(p))
    const name = near && ownName(near, found.seriesNo)
    const series = found.series ?? name
    if (!series) continue
    if (!found.series || !name || i < parts.length - 1) return { series, seriesNo: found.seriesNo }
    return SOUNDS_LIKE_ONE.test(name) && !SOUNDS_LIKE_ONE.test(series) ? { series: name, seriesNo: found.seriesNo } : { series, seriesNo: found.seriesNo, or: name }
  }
  return null
}

/** Reads the name of a series as a library writes it down: "Dark Olympus, 1", "The Dresden Files #1", "Fae & Alchemy ; 1". */
export function readSeries(raw: string): Told | null {
  const said = raw.replace(/[()[\]]/g, ' ').replace(/\s*(?:--|;)\s*/g, ', ').replace(/\s+/g, ' ').trim()
  const found = read(said, { inBrackets: true })
  // "Folio 781" is a shelf in a shop.
  const series = found ? found.series : /\d{3,}$/.test(said) ? null : nameOf(said)
  return series ? { series, seriesNo: found?.seriesNo ?? null } : null
}

/** "A Hercule Poirot Mystery" can be a series, when the same writer has more of them. */
export function perhapsSeries(title: string): string | null {
  const KIND = '(?:novel|novella|mystery|thriller|romance|story|adventure|book)'
  const said = title.match(new RegExp(`[([]\\s*(?:an?\\s)?([^()[\\]:]+?)\\s${KIND}\\s*[)\\]]`, 'i')) ?? title.match(new RegExp(`(?::|\\s[–—-])\\s+an?\\s([^()[\\]:]+?)\\s${KIND}\\s*$`, 'i'))
  const name = said && nameOf(said[1])
  return name && /\p{Lu}/u.test(name) && !/\s(of|in|the|and|a)$/i.test(name) && !wordsOf(name).every((w) => about.test(w)) ? name : null
}
