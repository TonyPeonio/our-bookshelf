import { describe, expect, it } from 'vitest'
import { freshShelf, logRow } from './device.ts'

// On its own because it is the slow one, and separate files run side by side.
const shelf = freshShelf()

describe('importing', () => {
  it('takes a big log', async () => {
    const all = Array.from({ length: 1200 }, (_, i) => logRow('Book number ' + i, { rating: (i % 10) + 1, note: 'It was "fine", mostly.' }))
    for (let i = 0; i < all.length; i += 200) {
      const res = await shelf.first.call('POST', '/import', { importId: crypto.randomUUID(), kind: 'log', items: all.slice(i, i + 200) })
      expect(res.status).toBe(200)
    }
    const lib = await shelf.first.library()
    expect(lib.books).toHaveLength(1200)
    expect(lib.readings).toHaveLength(1200)
  }, 30000)
})
