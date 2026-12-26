import { describe, expect, it } from 'vitest'
import { parseCsv } from '../shared/csv.ts'
import { parseDay, sayDay } from '../shared/dates.ts'
import { pickGenre } from '../shared/genre.ts'
import { toIsbn13 } from '../shared/isbn.ts'
import { kindleAuthors, parseKindle } from '../shared/kindle.ts'
import { parseLibby } from '../shared/libby.ts'
import { guessMapping, logToItems, readLogs, readStatus, type Cell, type LogSheet } from '../shared/log.ts'
import { authorKey, ShelfIndex, splitSeries, surname } from '../shared/match.ts'
import { mergeReading, planImport, fingerprint } from '../shared/plan.ts'
import { sayTimes, timesRead, type ImportItem, type Reader } from '../shared/types.ts'

const readers: Reader[] = [
  { id: 1, name: 'Wren', ribbon: 'berry', charm: 'leaf' },
  { id: 2, name: 'Rowan', ribbon: 'lagoon', charm: 'moon' },
]

describe('surnames', () => {
  it.each([
    ['Ursula K. Le Guin', 'Le Guin'], ['Daphne du Maurier', 'du Maurier'], ['Kurt Vonnegut Jr.', 'Vonnegut'], ['Emily St. John Mandel', 'Mandel'],
    ['Neil Gaiman, Terry Pratchett', 'Gaiman'], ['Ludwig van der Berg', 'van der Berg'], ['Voltaire', 'Voltaire'], ['', ''],
  ])('%s is shelved as %s', (name, last) => expect(surname(name)).toBe(last))
})

describe('ISBN', () => {
  it('accepts every way people write them', () => {
    expect(toIsbn13('978-0-547-92822-7')).toBe('9780547928227')
    expect(toIsbn13('054792822X')).toBe('9780547928227')
    expect(toIsbn13(9780547928227)).toBe('9780547928227')
    expect(toIsbn13('="9780547928227"')).toBe('9780547928227')
    expect(toIsbn13(345339681)).toBe('9780345339683')
  })
  it('refuses store barcodes and typos', () => {
    expect(toIsbn13('012345678905')).toBeNull()
    expect(toIsbn13('9780547928228')).toBeNull()
    expect(toIsbn13('')).toBeNull()
    expect(toIsbn13(null)).toBeNull()
  })
})

describe('recognising the same book', () => {
  const index = new ShelfIndex([
    { id: 'hobbit', title: 'The Hobbit', authors: 'J.R.R. Tolkien', isbn: '9780547928227' },
    { id: 'educated', title: 'Educated: A Memoir', authors: 'Tara Westover', isbn: null },
    { id: 'thrawn', title: 'Star Wars: Thrawn', authors: 'Timothy Zahn', isbn: null },
    { id: 'left', title: 'The Left Hand of Darkness', authors: 'Ursula K. Le Guin', isbn: null },
    { id: 'emma', title: 'Emma', authors: 'Jane Austen', isbn: null },
  ])
  const find = (title: string, authors = '', isbn: string | null = null) => index.find({ title, authors, isbn })

  it('matches across spellings', () => {
    expect(find('Hobbit, The', 'Tolkien, J.R.R.')).toBe('hobbit')
    expect(find('the hobbit')).toBe('hobbit')
    expect(find('Something else entirely', 'Nobody', '9780547928227')).toBe('hobbit')
    expect(find('Educated', 'Tara Westover')).toBe('educated')
    expect(find('Left Hand of Darkness (Hainish Cycle, #4)', 'Le Guin, Ursula K.')).toBe('left')
  })
  it('keeps different books apart', () => {
    expect(find('Star Wars: Dark Force Rising', 'Timothy Zahn')).toBeNull()
    expect(find('Emma', 'Alexander McCall Smith')).toBeNull()
    expect(find('Educated')).toBeNull()
  })
  it('keeps books apart that only a number tells apart', () => {
    const index = new ShelfIndex([
      { id: 'first', title: 'Ember School: The Trials (Book 1)', authors: 'Ada Finch', isbn: null },
      { id: 'road', title: 'Lantern Road', authors: 'Bo Marsh', isbn: null, series: 'The Lantern Road', seriesNo: '1' },
      { id: 'tide', title: 'Tidewater', authors: 'Bo Marsh', isbn: null, series: 'The Lantern Road', seriesNo: '4' },
    ])
    const find = (title: string, authors: string, series?: string, seriesNo?: string) => index.find({ title, authors, series, seriesNo })
    expect(find('Ember School: The Trials (Book 2)', 'Ada Finch')).toBeNull()
    expect(find('Ember School: The Trials (Book Two)', 'Ada Finch')).toBeNull()
    for (const same of ['Ember School: The Trials (Book One)', 'Ember School: The Trials', 'Ember School: The Trials (Kindle Edition)']) expect(find(same, 'Ada Finch')).toBe('first')
    expect(find('Lantern Road (The Lantern Road, #2)', 'Bo Marsh')).toBeNull()
    expect(find('Lantern Road', 'Bo Marsh', 'The Lantern Road', '2')).toBeNull()
    expect(find('Lantern Road', 'Bo Marsh', 'The Lantern Road', '1.0')).toBe('road')
    expect(find('Lantern Road', 'Bo Marsh')).toBe('road')
    // One with a title of its own is the same book, whatever number a list gives it.
    expect(find('Tidewater (The Lantern Road Book 5)', 'Bo Marsh')).toBe('tide')
    expect(find('Tidewater', 'Bo Marsh', 'The Lantern Road', '3')).toBe('tide')
  })
  it('reads author names either way round', () => {
    for (const n of ['Ursula K. Le Guin', 'Le Guin, Ursula K.', 'Ursula K. Le Guin; Someone Else']) expect(authorKey(n)).toBe('guin')
    expect(authorKey('Terry Pratchett and Neil Gaiman')).toBe('pratchett')
    expect(authorKey('Gabriel García Márquez')).toBe('marquez')
  })
  it('pulls the series out of a title', () => {
    expect(splitSeries('The Way of Kings (The Stormlight Archive, #1)')).toEqual({ title: 'The Way of Kings', series: 'The Stormlight Archive', seriesNo: '1' })
    expect(splitSeries('A Court of Thorns and Roses (A Court of Thorns and Roses Book 1)').seriesNo).toBe('1')
    expect(splitSeries('Dune').series).toBeNull()
  })
})

describe('dates', () => {
  it('understands how people log them', () => {
    expect(parseDay(new Date(Date.UTC(2024, 2, 18)))).toBe('2024-03-18')
    expect(parseDay('3/18/2024')).toBe('2024-03-18')
    expect(parseDay('18/3/24', { dayFirst: true })).toBe('2024-03-18')
    expect(parseDay('March 18, 2024')).toBe('2024-03-18')
    expect(parseDay('18th Mar 2024')).toBe('2024-03-18')
    expect(parseDay('Mar 2024')).toBe('2024-03')
    expect(parseDay('March', { yearHint: 2023 })).toBe('2023-03')
    expect(parseDay(2022)).toBe('2022')
    expect(parseDay(45369)).toBe('2024-03-18')
    expect(parseDay('2/30/2024')).toBeNull()
    expect(parseDay('soon')).toBeNull()
  })
  it('says them back', () => {
    expect(sayDay('2024-03-18')).toBe('18 March 2024')
    expect(sayDay('2024-03')).toBe('March 2024')
  })
})

describe('book log', () => {
  const load = (name: string, rows: Cell[][]) => readLogs({ name, rows })[0]
  const convert = (sheets: LogSheet[], fallback: 'read' | 'want' = 'read') =>
    logToItems(sheets, guessMapping(sheets), { readers, reader: 1, fallback })

  it('reads a tidy log', () => {
    const sheet = load('Books', [
      ['Title', 'Author', 'Date Started', 'Date Finished', 'Rating', 'Pages', 'Genre', 'Notes'],
      ['Piranesi', 'Susanna Clarke', new Date(Date.UTC(2024, 0, 2)), new Date(Date.UTC(2024, 0, 9)), 5, 245, 'Fantasy', 'Loved the statues'],
      ['Circe', 'Madeline Miller', null, null, 3.5, 393, 'Fantasy', null],
    ])
    const [a, b] = convert([sheet])
    expect(a).toMatchObject({ title: 'Piranesi', authors: 'Susanna Clarke', startedOn: '2024-01-02', finishedOn: '2024-01-09', rating: 10, pages: 245, status: 'read', note: 'Loved the statues', readers: [1] })
    expect(b).toMatchObject({ title: 'Circe', rating: 7, status: 'read', finishedOn: null })
  })

  it('copes with a heading above the table, yearly tabs and odd columns', () => {
    const y23 = load('2023', [["Wren's reading 2023!"], [], ['#', 'Book', 'By', 'Month', 'Stars'], [1, 'Emma', 'Austen, Jane', 'March', '★★★★'], [2, 'Dracula', 'Bram Stoker', null, '★★½'], ['Total', 2]])
    const tbr = load('TBR', [['Book', 'By'], ['Middlemarch', 'George Eliot']])
    const items = convert([y23, tbr])
    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({ title: 'Emma', authors: 'Jane Austen', finishedOn: '2023-03', rating: 8, status: 'read' })
    expect(items[1]).toMatchObject({ finishedOn: '2023', rating: 5 })
    expect(items[2]).toMatchObject({ title: 'Middlemarch', status: 'want', finishedOn: null })
  })

  it('reads a Goodreads export', () => {
    const [head, ...rows] = parseCsv(
      'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Date Read,Date Added,Exclusive Shelf,My Review,Read Count,Owned Copies\n' +
        '1,"The Name of the Wind (The Kingkiller Chronicle, #1)",Patrick Rothfuss,"Rothfuss, Patrick",,"=""0756404746""","=""9780756404741""",4,4.52,DAW,Paperback,722,2008,2021/06/14,2021/05/01,read,"Good, ""slow""",1,0\n' +
        '2,Babel,R.F. Kuang,"Kuang, R.F.",,"=""""","=""""",0,4.1,Voyager,Hardcover,545,2022,,2023/01/01,to-read,,0,0\n',
    )
    const items = convert([load('goodreads', [head, ...rows])])
    expect(items[0]).toMatchObject({ title: 'The Name of the Wind', series: 'The Kingkiller Chronicle', isbn: '9780756404741', rating: 8, pages: 722, year: 2008, finishedOn: '2021-06-14', status: 'read', note: 'Good, "slow"' })
    expect(items[1]).toMatchObject({ title: 'Babel', status: 'want', rating: null, isbn: null })
  })

  it('knows a Read column of dates from a Read column of ticks', () => {
    const dates = load('a', [['Title', 'Author', 'Read'], ['Emma', 'Jane Austen', '1/2/2024'], ['Dune', 'Frank Herbert', '13/2/2024']])
    expect(guessMapping([dates]).Read).toBe('finished')
    expect(convert([dates])[1].finishedOn).toBe('2024-02-13')
    const ticks = load('b', [['Title', 'Author', 'Read'], ['Emma', 'Jane Austen', 'x'], ['Dune', 'Frank Herbert', 'no']])
    expect(convert([ticks]).map((i) => i.status)).toEqual(['read', 'want'])
  })

  it('uses a column that says who read it', () => {
    const s = load('a', [['Title', 'Author', 'Who'], ['Emma', 'Jane Austen', 'Rowan'], ['Dune', 'Frank Herbert', 'both'], ['Circe', 'Madeline Miller', '']])
    expect(convert([s]).map((i) => i.readers)).toEqual([[2], [1, 2], [1]])
  })

  it('scales ratings out of ten and folds re-reads together', () => {
    const s = load('a', [['Title', 'Author', 'Score', 'Finished'], ['Emma', 'Jane Austen', 9, '1/5/2020'], ['Dune', 'Frank Herbert', 4, '2/5/2020'], ['Emma', 'Jane Austen', null, '1/5/2024']])
    const items = convert([s])
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ rating: 9, finishedOn: '2024-01-05' })
    expect(items[1].rating).toBe(4)
  })

  it('finds titles even without headings', () => {
    const s = load('a', [['Wuthering Heights', 5], ['The Secret Garden', 4], ['A Room with a View', 3]])
    expect(convert([s]).map((i) => i.title)).toEqual(['Wuthering Heights', 'The Secret Garden', 'A Room with a View'])
  })

  it('understands status words', () => {
    const say = (s: string) => readStatus(s)
    expect(['Finished', 'to-read', 'TBR', 'Currently Reading', 'DNF', 'Yes', 'unread', 'banana'].map(say)).toEqual(['read', 'want', 'want', 'reading', 'stopped', 'read', 'want', null])
  })
})

describe('Libby', () => {
  const at = (d: string) => new Date(d + 'T18:00:00').getTime()
  const event = (title: string, activity: string, day: string, extra = {}) => ({
    title: { text: title, url: 'https://share.libbyapp.com/title/1' }, author: 'Ann Patchett', isbn: '9780547928227', timestamp: at(day), activity,
    details: activity === 'Borrowed' ? '21 days' : '', cover: { url: 'https://img1.od-cdn.com/x.jpg', format: 'ebook' }, ...extra,
  })
  it('folds events into loans', () => {
    const text = JSON.stringify({ version: 1, timeline: [
      event('Tom Lake', 'Returned', '2024-03-15'), event('Tom Lake', 'Borrowed', '2024-03-01'),
      event('Commonwealth', 'Borrowed', '2024-06-01', { isbn: '' }), event('Bel Canto', 'Placed on hold', '2024-06-02', { isbn: '' }),
    ] })
    const loans = parseLibby(text, 1, '2024-06-05')
    const by = (t: string) => loans.find((l) => l.title === t)!
    expect(loans).toHaveLength(3)
    expect(by('Tom Lake')).toMatchObject({ returned: true, current: false, status: null, startedOn: '2024-03-01', finishedOn: '2024-03-15' })
    expect(by('Commonwealth')).toMatchObject({ current: true, dueOn: '2024-06-22', status: 'reading', returned: false })
    expect(by('Bel Canto')).toMatchObject({ status: 'want', returned: false, current: false })
    expect(parseLibby(text, 1, '2024-08-01').find((l) => l.title === 'Commonwealth')).toMatchObject({ current: false, returned: true })
  })
  it('knows which library lent it, but not which one it is waiting for', () => {
    const at = (library: unknown) => ({ library })
    const text = JSON.stringify({ version: 1, timeline: [
      event('Tom Lake', 'Borrowed', '2024-05-01', at({ text: 'Hill Library' })), event('Tom Lake', 'Placed on hold', '2024-04-01', at({ text: 'Bay Library' })),
      event('Tom Lake', 'Borrowed', '2023-03-01', at('Mill Library ')), event('Bel Canto', 'Placed on hold', '2024-06-02', at({ text: 'Bay Library' })), event('Commonwealth', 'Borrowed', '2024-06-01'),
    ] })
    const loans = parseLibby(text, 1, '2024-06-05')
    expect(Object.fromEntries(loans.map((l) => [l.title, l.libraries]))).toEqual({ 'Tom Lake': ['Hill Library', 'Mill Library'], 'Bel Canto': undefined, Commonwealth: undefined })
  })
  it('reads the spreadsheet version', () => {
    const loans = parseLibby('cover,title,author,publisher,ISBN,timestamp,activity,details,library\nhttps://img1.od-cdn.com/x.jpg,"Tom Lake, a novel",Ann Patchett,Harper,9780547928227,"March 01, 2024 18:22",Borrowed,21 days,City Library\n', 2, '2024-08-01')
    expect(loans[0]).toMatchObject({ title: 'Tom Lake, a novel', startedOn: '2024-03-01', returned: true, readers: [2], libraries: ['City Library'] })
  })
  it('explains itself when the file is something else', () => {
    expect(() => parseLibby('{"a":1}', 1)).toThrow(/Libby timeline/)
  })
})

describe('Kindle', () => {
  it('tells Kindle Unlimited from bought books', () => {
    const { books, kuNow } = parseKindle(JSON.stringify({ items: [
      { asin: 'B1', title: 'Fourth Wing (The Empyrean Book 1)', authors: ['Yarros, Rebecca:'], originType: 'PURCHASE', percentageRead: 98, productUrl: 'https://m.media-amazon.com/images/I/x.jpg' },
      { asin: 'B2', title: 'Legends & Lattes', authors: ['Baldree, Travis:'], originType: 'KINDLE_UNLIMITED', percentageRead: 40 },
      { asin: 'B3', title: 'A Sample', resourceType: 'EBOOK_SAMPLE' }, { asin: 'B2', title: 'Legends & Lattes' },
    ], ku: [] }), 2)
    expect(books).toHaveLength(2)
    expect(books[0]).toMatchObject({ kind: 'kindle', status: 'read', series: 'The Empyrean', authors: 'Rebecca Yarros' })
    expect(books[1]).toMatchObject({ kind: 'ku', status: 'reading', readers: [2] })
    expect(kuNow).toEqual(['B2'])
  })
  it('knows the newer name, and asks about words it has not seen', () => {
    const text = (marks: (string | undefined)[]) => JSON.stringify({ items: marks.map((originType, i) => ({ asin: 'B' + i, title: 'Book ' + i, originType })), ku: [] })
    const list = parseKindle(text(['KINDLE_PLUS', 'KindlePlus', 'Kindle+', 'KindleUnlimited', 'Ku', 'Prime', 'PURCHASE', 'ComicsUnlimited', undefined]), 1)
    expect(list.kuNow).toEqual(['B0', 'B1', 'B2', 'B3', 'B4'])
    expect(list.marks).toEqual([])
    const renamed = text(['Bookflix', 'Bookflix', 'Purchase', undefined])
    expect(parseKindle(renamed, 1).marks).toEqual([{ mark: 'Bookflix', count: 2 }])
    expect(parseKindle(renamed, 1, ['Bookflix']).kuNow).toEqual(['B0', 'B1'])
  })
  it('keeps returned loans, but not refunds, samples or library books', () => {
    const { books, kuNow } = parseKindle(JSON.stringify({ v: 2, items: [
      { asin: 'B1', title: 'Held', authors: ['Ann Leckie'], originType: 'KindleUnlimited', returned: false },
      { asin: 'B2', title: 'Salt &amp; Smoke', authors: ['Peng Shepherd', ' Neil Gaiman'], originType: 'KindleUnlimited', returned: true, readStatus: 'UNREAD' },
      { asin: 'B3', title: 'Finished', authors: [], originType: 'KindleUnlimited', returned: true, readStatus: 'READ' },
      { asin: 'B4', title: 'Refunded', originType: 'Purchase', returned: true }, { asin: 'B5', title: 'A Taste', originType: 'Sample' },
      { asin: 'B6', title: 'From the Library', originType: 'PublicLibraryLending', returned: true }, { asin: 'B7', title: 'Oxford Dictionary', originType: 'DeviceRegistration' },
      { asin: 'B8', title: 'Bought', originType: 'Purchase', readStatus: 'READ' },
    ] }), 1)
    expect(books.map((b) => [b.externalId, b.kind, b.current, b.status])).toEqual([
      ['B1', 'ku', true, null], ['B2', 'ku', false, null], ['B3', 'ku', false, 'read'], ['B8', 'kindle', true, 'read'],
    ])
    expect(books[1]).toMatchObject({ title: 'Salt & Smoke', authors: 'Peng Shepherd, Neil Gaiman', url: 'https://www.amazon.com/dp/B2' })
    expect(kuNow).toEqual(['B1'])
  })
  it('counts how often a loan was borrowed, if the bookmark did', () => {
    const list = (v: number, borrowed?: number) => parseKindle(JSON.stringify({ v, items: [{ asin: 'B01', title: 'Tidewater', originType: 'Ku', borrowed }, { asin: 'B02', title: 'Nightjar', originType: 'Purchase', borrowed: 1 }] }), 1)
    expect(list(4, 3).books.map((b) => b.borrowed)).toEqual([3, 0])
    expect(list(3).books.map((b) => b.borrowed)).toEqual([1, 0])
    expect([1, 2, 3, 4].map((v) => list(v).uncounted)).toEqual([false, false, true, false])
  })
  it('untangles author names', () => {
    expect(kindleAuthors(['Pratchett, Terry:Gaiman, Neil:'])).toBe('Terry Pratchett, Neil Gaiman')
  })
})

describe('how often a book was read', () => {
  it('is once unless someone says so, and reading it again keeps the times before', () => {
    expect([undefined, { status: 'want' as const, times: null }, { status: 'read' as const, times: null }, { status: 'read' as const, times: 3 }, { status: 'reading' as const, times: 1 }].map(timesRead)).toEqual([0, 0, 1, 3, 1])
    expect([1, 2, 3].map(sayTimes)).toEqual(['once', 'twice', '3 times'])
  })
  const list = (rows: Cell[][]) => {
    const sheets = readLogs({ name: 'Books', rows })
    return logToItems(sheets, guessMapping(sheets), { readers, reader: 1, fallback: 'want' }).map((i) => [i.title, i.status, i.times])
  }
  it('comes from a column of the log', () => {
    expect(list([['Title', 'Author', 'Read Count'], ['Tidewater', 'Ada Finch', 3], ['Hollow Hill', 'Ada Finch', 1], ['Nightjar', 'Ada Finch', 0]])).toEqual([
      ['Tidewater', 'read', 3], ['Hollow Hill', 'read', undefined], ['Nightjar', 'want', undefined],
    ])
    expect(guessMapping(readLogs({ name: 'Books', rows: [['Title', 'Author', 'Times read', 'Average rating'], ['Tidewater', 'Ada Finch', 3, 4.2]] }))).toMatchObject({ 'Times read': 'times', 'Average rating': '' })
  })
  it('comes from a book finished on different days, but not from one that is simply there twice', () => {
    expect(list([
      ['Title', 'Author', 'Date finished'],
      ['Tidewater', 'Ada Finch', '2022-05-01'], ['Tidewater', 'Ada Finch', '2024-07-09'], ['Tidewater', 'Ada Finch', '2022-05-01'], ['Tidewater', 'Ada Finch', null],
      ['Hollow Hill', 'Ada Finch', '2023-01-02'], ['Hollow Hill', 'Ada Finch', '2023'],
    ])).toEqual([['Tidewater', 'read', 2], ['Hollow Hill', 'read', undefined]])
  })
})

describe('folding in a loan', () => {
  const old = { status: 'stopped' as const, startedOn: null, finishedOn: null, rating: null, note: 'Not for me', times: null }
  const back = (kind: 'ku' | 'log'): ImportItem => ({ kind, externalId: 'x', title: 'Emma', authors: '', readers: [1], status: 'read', current: false })
  it('leaves a book you set aside alone when the loan goes back', () => {
    expect(mergeReading(old, back('ku'))).toEqual(old)
    expect(mergeReading({ ...old, status: 'reading' }, back('ku'))!.status).toBe('read')
    expect(mergeReading(old, back('log'))!.status).toBe('read')
  })
})

describe('planning an import', () => {
  const item = (title: string, extra: Partial<ImportItem> = {}): ImportItem => ({ kind: 'log', externalId: title, title, authors: 'Jane Austen', readers: [1], status: 'read', ...extra })
  const shelf = [
    { id: 'emma', title: 'Emma', authors: 'Jane Austen', isbn: null },
    { id: 'gone', title: 'Persuasion', authors: 'Jane Austen', isbn: null, removed: true },
  ]
  it('adds, updates, skips and respects removals', () => {
    const known = [{ kind: 'log', externalId: 'Emma', bookId: 'emma', seen: fingerprint(item('Emma')) }]
    const steps = planImport(shelf, known, [item('Emma'), item('Emma', { rating: 9 }), item('Persuasion'), item('Lady Susan'), item('Lady Susan', { externalId: 'again' })], [])
    expect(steps.map((s) => s.do)).toEqual(['same', 'update', 'leave', 'add', 'update'])
    expect(steps[3].bookId).toBe(steps[4].bookId)
  })
  it('lets the log correct itself, but never lets a loan undo a finished book', () => {
    const old = { status: 'read' as const, startedOn: null, finishedOn: '2024-01-01', rating: 6, note: 'mine', times: null }
    expect(mergeReading(old, item('Emma', { rating: 9 }))).toMatchObject({ rating: 9, finishedOn: '2024-01-01', note: 'mine' })
    expect(mergeReading(old, item('Emma', { kind: 'libby', status: 'reading', startedOn: '2023-12-01' }))).toMatchObject({ status: 'read', rating: 6, startedOn: '2023-12-01' })
    expect(mergeReading(null, item('Emma', { status: null }))).toBeNull()
  })
  it('keeps the highest count of how often a book was read', () => {
    const old = { status: 'read' as const, startedOn: null, finishedOn: null, rating: null, note: null, times: 3 }
    expect(mergeReading(old, item('Emma', { times: 2 }))!.times).toBe(3)
    expect(mergeReading({ ...old, times: null }, item('Emma', { times: 2 }))!.times).toBe(2)
    expect(mergeReading({ ...old, times: null }, item('Emma'))!.times).toBeNull()
    // A row from before anyone counted is still the same row.
    expect(fingerprint(item('Emma', { times: null }))).toBe(fingerprint(item('Emma')))
    expect(fingerprint(item('Emma', { times: 2 }))).not.toBe(fingerprint(item('Emma')))
  })
})

it('chooses one genre from many subjects', () => {
  expect(pickGenre(['Fantasy', 'Arkenstone', 'juvenile fantasy'])).toBe('Fantasy')
  expect(pickGenre(['English literature'])).toBe('Fiction')
  // A story that touches on psychology is still a story, and a stray subject far down the list doesn't count.
  expect(pickGenre(['Sea stories', 'Fiction', 'Fishers', 'Old age', 'Cuba', 'Courage', 'Psychology'])).toBe('Fiction')
  expect(pickGenre(['Non-fiction', 'Psychology'])).toBe('Mind & self')
  expect(pickGenre([...Array(25).fill('Cosmology'), 'Physics', 'Literature'])).toBe('Science')
  expect(pickGenre(['Civilization, history', ...Array(30).fill('Human beings'), 'Comic books, strips'])).toBe('History')
  expect(pickGenre([...Array(30).fill('Mothers, fiction'), 'Crime, fiction'])).toBe('Fiction')
  expect(pickGenre([])).toBeNull()
})
