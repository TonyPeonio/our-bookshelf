/**
 * The Kindle helper: a bookmark you click on Amazon while signed in.
 * It asks Amazon for your own list, the same way the page itself does, and puts it on your clipboard.
 * On the Content Library (www.amazon.com) that includes loans you've returned. The Kindle library (read.amazon.com)
 * only has what you hold now, but knows how far you've read.
 * It has to be completely self-contained, because it is turned into the text of a bookmark.
 */
export function kindleHelper() {
  const D = document
  const old = D.getElementById('shelf-helper')
  if (old) old.remove()
  const reader = /^read\.amazon\./.test(location.hostname)
  if (!reader && !/^www\.amazon\./.test(location.hostname)) {
    alert('Open your Kindle books on Amazon first (the link is on your bookshelf), then click this bookmark again.')
    return
  }
  const box = D.createElement('div')
  box.id = 'shelf-helper'
  box.style.cssText =
    'position:fixed;z-index:2147483647;top:24px;right:24px;width:290px;padding:18px 20px;background:#f4ecd8;color:#3a2f27;' +
    'font:16px/1.45 Georgia,serif;border:3px solid #8a6038;box-shadow:0 8px 30px rgba(0,0,0,.35)'
  const words = D.createElement('div')
  const button = D.createElement('button')
  button.style.cssText =
    'display:none;margin-top:12px;padding:10px 16px;font:inherit;color:#fff;background:#4f6f42;border:0;cursor:pointer'
  box.append(words, button)
  D.body.append(box)
  const say = (s: string) => {
    words.textContent = s
  }
  // Amazon is asked for "KindleUnlimited" but answers "Ku". It renamed the whole thing to Kindle+ in October 2026.
  const unlimited = (b: { originType?: string }) => /^ku$|kindle.?(unlimited|plus|\+)/i.test(b.originType || '')

  const offer = (list: object, summary: string) => {
    const text = JSON.stringify(list)
    say(summary)
    button.textContent = 'Copy my list'
    button.style.display = 'block'
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text)
      } catch {
        const area = D.createElement('textarea')
        area.value = text
        box.append(area)
        area.select()
        D.execCommand('copy')
        area.remove()
      }
      say('Copied. Go back to your bookshelf and press Paste.')
      button.style.display = 'none'
    }
  }

  /* ---- The Kindle library: what you have now ---- */
  type Row = { asin: string; originType?: string }
  const list = async (extra: string) => {
    const rows: Row[] = []
    let token = ''
    for (let page = 0; page < 200; page++) {
      const res = await fetch(
        '/kindle-library/search?query=&libraryType=BOOKS&sortType=recency&querySize=50' +
          extra + (token ? '&paginationToken=' + encodeURIComponent(token) : ''),
        { credentials: 'include', headers: { accept: 'application/json' } },
      )
      if (!res.ok) throw new Error('Amazon said ' + res.status)
      const data = await res.json()
      rows.push(...(data.itemsList || []))
      if (!extra) say('Reading your Kindle library: ' + rows.length + ' books so far.')
      if (!data.paginationToken || data.paginationToken === token) break
      token = data.paginationToken
    }
    return rows
  }
  const fromLibrary = async () => {
    say('Reading your Kindle library.')
    const items = await list('')
    let ku = items.filter(unlimited).map((b) => b.asin)
    for (const name of ['KINDLE_UNLIMITED', 'KINDLE_PLUS']) {
      if (ku.length) break
      // Fall back to asking for only those, unless Amazon ignored that and sent everything.
      const some = await list('&originType=' + name).catch(() => [])
      if (some.length < items.length) ku = some.map((b) => b.asin)
    }
    offer({ from: 'bookshelf', v: 1, items, ku }, items.length + ' books, ' + ku.length + ' from Kindle Unlimited. This page only has the ones you hold now.')
  }

  /* ---- The Content Library: returned loans too ---- */
  type Item = {
    asin: string; title: string; authors?: string; originType?: string; productImage?: string; readStatus?: string
    /** Active, or Revoked for a loan that has gone back. */
    statusFromPlatformSearch?: string
    /** When you got it, in words and as a moment. */
    acquiredDate?: string
    acquiredTime?: number | string
    bookProducerDetails?: { role?: string; name?: string }[]
  }
  const pageToken = async () => {
    const here = (window as { csrfToken?: string }).csrfToken
    if (here && /\/mycd\//.test(location.pathname)) return here
    const res = await fetch('/hz/mycd/digital-console/contentlist/booksAll/dateDsc/', { credentials: 'include' })
    const found = (await res.text()).match(/csrfToken["']?\s*[=:]\s*["']([^"']+)/)
    if (!found) throw new Error('it wants you to sign in')
    return found[1]
  }
  const fromContents = async () => {
    say('Reading your Kindle books.')
    const csrfToken = await pageToken()
    // Amazon lists some books more than once, such as one you borrowed twice, so every different row is kept.
    const rows = new Map<string, Item>()
    const day = (b: Item) => b.acquiredDate || (b.acquiredTime ? new Date(Number(b.acquiredTime)).toDateString() : '')
    const seen = new Set<string>()
    const read = async (which: object) => {
      const got = new Set<string>()
      for (let page = 0, start = 0; page < 200; page++) {
        const res = await fetch('/hz/mycd/digital-console/ajax', {
          method: 'POST',
          credentials: 'include',
          headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            activity: 'GetContentOwnershipData',
            activityInput: JSON.stringify({
              contentType: 'Ebook', contentCategoryReference: 'booksAll', ...which, showSharedContent: true, surfaceType: 'LargeDesktop',
              fetchCriteria: { sortOrder: 'DESCENDING', sortIndex: 'DATE', startIndex: start, batchSize: 100, totalContentCount: -1 },
            }),
            clientId: 'MYCD_WebService',
            csrfToken,
          }).toString(),
        })
        if (!res.ok) throw new Error('Amazon said ' + res.status)
        const data = (await res.json()).GetContentOwnershipData
        if (!data || !Array.isArray(data.items)) throw new Error('the answer made no sense')
        const before = got.size
        for (const b of data.items as Item[]) {
          if (!b.asin || !b.title) continue
          got.add(b.asin)
          seen.add(b.asin)
          const key = [b.asin, b.originType, b.statusFromPlatformSearch, day(b)].join()
          if (!rows.has(key)) rows.set(key, b)
        }
        start += data.items.length
        say('Reading your Kindle books and old loans: ' + seen.size + ' so far.')
        // Amazon's own "is there more" flag can't be trusted, but its total can.
        if (!data.items.length || (data.numberOfItems ? start >= data.numberOfItems : got.size === before)) break
        await new Promise((r) => setTimeout(r, 250))
      }
      return got
    }

    const now = await read({ itemStatusList: ['Active'] })
    const kinds = [
      'Purchase', 'PublicLibraryLending', 'PersonalLending', 'Sample', 'ComicsUnlimited', 'KOLL', 'RFFLending', 'Pottermore', 'Prime',
      'Rental', 'DeviceRegistration', 'FreeTrial', 'KindleUnlimited', 'Comixology', 'Sharing',
    ]
    let whole = false
    let trouble = ''
    // Once by kind and once without, because each can list books that the other leaves out.
    for (const more of [{ originTypes: kinds }, {}]) {
      try {
        await read({ itemStatusList: ['Active', 'Expired'], excludeExpiredItemsFor: [], ...more })
        whole = true
      } catch (e) {
        trouble = (e as Error).message
      }
    }

    /** A loan goes by its own status. Asking for only the active ones can bring back old loans as well. */
    const gone = (b: Item) => {
      const status = b.statusFromPlatformSearch || ''
      if (unlimited(b) && /revoked|expired|returned|ended/i.test(status)) return true
      return !/^active$/i.test(status) && !now.has(b.asin)
    }
    const same = new Map<string, Item[]>()
    for (const b of rows.values()) same.set(b.asin, [...(same.get(b.asin) || []), b])
    const items = [...same.values()].map((all) => {
      // A sample or a library loan of a book shouldn't hide that you've had the real one.
      const real = all.filter((b) => !/sample|lending|registration/i.test(b.originType || ''))
      const list = real.length ? real : all
      const held = list.find((b) => !gone(b))
      const b = held || list.find(unlimited) || list[0]
      const names = (b.bookProducerDetails || []).filter((p) => /author/i.test(p.role || '') && p.name).map((p) => p.name)
      return {
        asin: b.asin, title: b.title, authors: names.length ? names : (b.authors || '').split(','), originType: b.originType,
        productUrl: b.productImage, readStatus: list.some((x) => x.readStatus === 'READ') ? 'READ' : b.readStatus, returned: !held,
        // Amazon never says how often you read a book. Borrowing it again on another day is the nearest it gets.
        borrowed: new Set(all.filter(unlimited).map(day).filter(Boolean)).size || 1,
      }
    })

    const here = items.filter((b) => !b.returned).length
    const held = items.filter((b) => unlimited(b) && !b.returned).length
    const back = items.filter((b) => unlimited(b) && b.returned).length
    const again = items.filter((b) => b.borrowed > 1).length
    let summary = here + (here === 1 ? ' book' : ' books') + ' now, ' + held + ' from Kindle Unlimited. ' +
      (back ? 'Plus ' + back + (back === 1 ? ' loan' : ' loans') + ' you’ve returned.' + (again ? ' You borrowed ' + again + ' of them more than once.' : '')
        : whole ? 'Amazon didn’t list any you’ve returned.'
        : 'Amazon wouldn’t list the ones you’ve returned (' + trouble + ').')
    // Nobody can hold more than 20 loans. If this looks wrong, say what Amazon called everything: it helps to fix it, and names no books.
    if (!back || held > 20) {
      const words: Record<string, number> = {}
      for (const b of rows.values()) {
        const word = (b.originType || 'no kind') + ' ' + (b.statusFromPlatformSearch || 'no status')
        words[word] = (words[word] || 0) + 1
      }
      summary += ' If that’s not right, these are Amazon’s own words for them: ' + Object.keys(words).map((w) => w + ' ' + words[w]).join(', ') + '.'
    }
    offer({ from: 'bookshelf', v: 4, items }, summary)
  }

  const run = reader ? fromLibrary : fromContents
  run().catch((e) => say("Amazon wouldn't share the list (" + e.message + '). Make sure you are signed in, then try again.'))
}

export const kindleBookmark = () => 'javascript:' + encodeURIComponent(`(${kindleHelper.toString()})()`)
