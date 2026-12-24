// Connects `home.ts` to Cloudflare. One Durable Object holds the one shelf, so every save goes through the same place.
import { answer, type Store } from './home.ts'

interface Sql {
  exec<T>(query: string, ...values: (string | number)[]): Iterable<T>
}
interface State {
  storage: { sql: Sql; transactionSync<T>(work: () => T): T }
}
interface Env {
  SHELF: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } }
  SITES: string
  RESCUE?: string
}

/** One row can hold two megabytes, so longer files are kept in parts. */
const PART = 400_000

function openStore({ storage }: State): Store {
  const { sql } = storage
  sql.exec('CREATE TABLE IF NOT EXISTS files (name TEXT, part INTEGER, text TEXT, PRIMARY KEY (name, part)) WITHOUT ROWID')
  return {
    get(name) {
      const parts = [...sql.exec<{ text: string }>('SELECT text FROM files WHERE name = ? ORDER BY part', name)]
      return parts.length ? parts.map((p) => p.text).join('') : null
    },
    put(name, text) {
      storage.transactionSync(() => {
        sql.exec('DELETE FROM files WHERE name = ?', name)
        for (let at = 0, part = 0; at === 0 || at < text.length; part++) {
          let end = at + PART
          // Never cut an emoji in half.
          if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end++
          sql.exec('INSERT INTO files (name, part, text) VALUES (?, ?, ?)', name, part, text.slice(at, end))
          at = end
        }
      })
    },
    drop: (name) => void sql.exec('DELETE FROM files WHERE name = ?', name),
    names: (prefix) => [...sql.exec<{ name: string }>('SELECT DISTINCT name FROM files WHERE substr(name, 1, ?) = ?', prefix.length, prefix)].map((r) => r.name),
  }
}

export class Shelf {
  private store: Store
  private env: Env
  constructor(state: State, env: Env) {
    this.store = openStore(state)
    this.env = env
  }
  fetch(req: Request) {
    return answer(req, this.store, { sites: this.env.SITES.split(' '), rescue: this.env.RESCUE })
  }
}

export default {
  fetch(req: Request, env: Env): Response | Promise<Response> {
    if (!new URL(req.url).pathname.startsWith('/api/')) return new Response('This is where the bookshelf keeps its books.', { status: 404 })
    return env.SHELF.get(env.SHELF.idFromName('our shelf')).fetch(req)
  },
}
