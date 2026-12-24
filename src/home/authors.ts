import { COUNTRIES } from '../../shared/countries.ts'

const WIKIDATA = 'https://query.wikidata.org/sparql'
/** Writer, author, novelist, poet, children's writer, playwright, screenwriter, journalist, essayist, comics writer, science fiction writer. */
const WRITERS = 'Q36180 Q482980 Q6625963 Q49757 Q4853732 Q214917 Q28389 Q1930187 Q11774202 Q11892507 Q18844224'
export const AT_ONCE = 40

/** The first author, who decides where on the map a book goes. */
export const firstAuthor = (authors: string): string => authors.split(/[,;&]/)[0].trim()

/** "J.R.R. Tolkien" and "Ursula K Le Guin" are filed under "J. R. R. Tolkien" and "Ursula K. Le Guin". */
export function spellings(name: string): string[] {
  const apart = name.replace(/\b(\p{Lu})\.(?=\p{Lu})/gu, '$1. ').replace(/(^|\s)(\p{Lu})(?=\s)/gu, '$1$2.')
  return [...new Set([name, apart])]
}

export function question(names: string[]): string {
  const said = names.flatMap(spellings).flatMap((n) => ['en', 'mul'].map((l) => `${JSON.stringify(n)}@${l}`))
  return `SELECT ?name ?who (MAX(?n) AS ?known) (COUNT(?job) AS ?writes) (GROUP_CONCAT(DISTINCT ?c) AS ?citizen) (GROUP_CONCAT(DISTINCT ?b) AS ?born) WHERE {
  VALUES ?name { ${said.join(' ')} }
  VALUES ?is { rdfs:label skos:altLabel }
  ?who ?is ?name ; wdt:P31 wd:Q5 ; wikibase:sitelinks ?n .
  OPTIONAL { VALUES ?job { ${WRITERS.replace(/Q/g, 'wd:Q')} } ?who wdt:P106 ?job }
  OPTIONAL { ?who wdt:P27/wdt:P297 ?c }
  OPTIONAL { ?who wdt:P19/wdt:P17/wdt:P297 ?b }
} GROUP BY ?name ?who`
}

type Row = Partial<Record<'name' | 'who' | 'known' | 'writes' | 'citizen' | 'born', { value: string }>>

/** Picks the best known writer of each name, and the country they come from. */
export function answers(names: string[], rows: Row[]): Map<string, string> {
  const people = rows.map((r) => ({
    name: r.name?.value ?? '', who: r.who?.value ?? '', known: Number(r.known?.value) || 0, writes: Number(r.writes?.value) > 0,
    citizen: (r.citizen?.value ?? '').split(' ').filter((c) => COUNTRIES.includes(c)), born: (r.born?.value ?? '').split(' ').filter((c) => COUNTRIES.includes(c)),
  }))
  const found = new Map<string, string>()
  for (const name of names) {
    const called = people.filter((p) => spellings(name).includes(p.name))
    const writers = called.filter((p) => p.writes).sort((a, b) => b.known - a.known)
    // Someone who isn't down as a writer is only believed when nobody shares their name.
    const person = writers[0] ?? (new Set(called.map((p) => p.who)).size === 1 ? called[0] : undefined)
    if (!person) continue
    // With several passports, the one from where they were born says best where they are from.
    const from = person.citizen.find((c) => person.born.includes(c)) ?? person.citizen[0] ?? person.born[0]
    if (from) found.set(name, from)
  }
  return found
}

/** Asks Wikidata. Undefined when nobody answered, which is not the same as not knowing. */
export async function ask<T>(query: string): Promise<T[] | undefined> {
  try {
    const res = await fetch(WIKIDATA, {
      method: 'POST', headers: { accept: 'application/sparql-results+json' }, body: new URLSearchParams({ query }),
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000),
    })
    if (!res.ok) return undefined
    return ((await res.json()) as { results: { bindings: T[] } }).results.bindings
  } catch {
    return undefined
  }
}

/** Where authors are from, by name. */
export async function whereFrom(names: string[]): Promise<Map<string, string> | undefined> {
  const rows = await ask<Row>(question(names))
  return rows && answers(names, rows)
}
