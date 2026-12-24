import type { Context, MiddlewareHandler } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { ReaderId } from '../shared/types.ts'

export interface Env {
  DB: D1Database
  GOOGLE_BOOKS_KEY?: string
}
export interface Vars {
  tokenHash: string
  me: ReaderId | null
}
export type App = { Bindings: Env; Variables: Vars }

const COOKIE = 'shelf'
const YEAR = 60 * 60 * 24 * 365
const HOUR = 60 * 60 * 1000

const WORDS = (
  'acorn amber apple apricot arbor aspen aster autumn badger bakery barley basil beacon bean bee beech berry birch ' +
  'biscuit blanket blossom bluebell bramble brook butter button cabin candle canoe cedar cherry chestnut cider clover ' +
  'cobble cocoa copper cottage cove cricket crumble daisy dapple dawn dew dove drizzle dumpling dusk ember fable fawn ' +
  'feather fern fiddle field finch firefly fleece flint forest fox garden garnet ginger glade goose granite grove harbor ' +
  'harvest hazel hearth heather hedge heron hollow honey ivy jam juniper kettle kindle kite ladle lagoon lantern larch ' +
  'laurel lavender leaf lemon lichen lilac linen lupin maple marble marigold meadow melon mint mitten moon moss mulberry ' +
  'muffin nettle nutmeg oak oat olive orchard otter owl parsley parsnip pebble pepper pine plum pocket pond poppy ' +
  'porridge pumpkin quail quilt rabbit rain raisin reed ripple river robin rosemary rowan rye saffron sage scarf seed ' +
  'shell shore slate snow sorrel sparrow spruce squash starling stream sunrise syrup teapot thicket thistle thyme toast ' +
  'truffle tulip turnip twig umber velvet violet walnut warbler wheat whistle willow winter wool wren yarrow'
).split(' ')

/** Six gentle words. Easy to read aloud, and far too many combinations to guess. */
export function makeHouseKey(): string {
  const picks = crypto.getRandomValues(new Uint32Array(6))
  return [...picks].map((n) => WORDS[n % WORDS.length]).join('-')
}

export const tidyKey = (s: string) => s.toLowerCase().match(/[a-z]+/g)?.join('-') ?? ''

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Signs this device in and returns the statement that remembers it. */
export async function startSession(c: Context<App>, me: ReaderId | null): Promise<D1PreparedStatement> {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, '')
  setCookie(c, COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:',
    maxAge: YEAR,
  })
  return c.env.DB.prepare('INSERT INTO sessions (token_hash, reader_id, created_at) VALUES (?, ?, ?)').bind(
    await sha256(token),
    me,
    Date.now(),
  )
}

export async function whoIs(c: Context<App>): Promise<{ tokenHash: string; me: ReaderId | null } | null> {
  const token = getCookie(c, COOKIE)
  if (!token) return null
  const tokenHash = await sha256(token)
  const row = await c.env.DB.prepare('SELECT reader_id FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ reader_id: ReaderId | null }>()
  return row ? { tokenHash, me: row.reader_id } : null
}

export const signedIn: MiddlewareHandler<App> = async (c, next) => {
  const who = await whoIs(c)
  if (!who) return c.json({ error: 'This device needs the house key first.' }, 401)
  c.set('tokenHash', who.tokenHash)
  c.set('me', who.me)
  await next()
}

/** Browsers always say where a write came from. Refuse any that came from another site. */
export const sameSite: MiddlewareHandler<App> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('origin')
    if (origin && new URL(origin).host !== new URL(c.req.url).host) {
      return c.json({ error: 'That request came from another site.' }, 403)
    }
  }
  await next()
}

/** True when this visitor has guessed wrong too often. Every call counts as one try. */
export async function tooManyTries(c: Context<App>): Promise<boolean> {
  const who = (await sha256(c.req.header('cf-connecting-ip') ?? 'local')).slice(0, 16)
  const now = Date.now()
  const [, , mine, all] = await c.env.DB.batch<{ n: number }>([
    c.env.DB.prepare('DELETE FROM join_attempts WHERE at < ?').bind(now - HOUR),
    c.env.DB.prepare('INSERT INTO join_attempts (who, at) VALUES (?, ?)').bind(who, now),
    c.env.DB.prepare('SELECT count(*) AS n FROM join_attempts WHERE who = ?').bind(who),
    c.env.DB.prepare('SELECT count(*) AS n FROM join_attempts'),
  ])
  return mine.results[0].n > 12 || all.results[0].n > 300
}
