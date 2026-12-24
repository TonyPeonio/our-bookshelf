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
  // Amazon renamed Kindle Unlimited to Kindle+ in October 2026, so look for either name.
  const unlimited = (b: { originType?: string }) => /unlimited|kindle.?(plus|\+)/i.test(b.originType || '')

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
  const contents = async (csrfToken: string, doing: string, which: object) => {
    const found = new Map<string, Item>()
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
      const before = found.size
      for (const b of data.items as Item[]) if (b.asin && b.title && !found.has(b.asin)) found.set(b.asin, b)
      start += data.items.length
      say(doing + ' ' + found.size + ' so far.')
      // Amazon's own "is there more" flag can't be trusted, but its total can.
      if (!data.items.length || (data.numberOfItems ? start >= data.numberOfItems : found.size === before)) break
      await new Promise((r) => setTimeout(r, 250))
    }
    return found
  }
  const fromContents = async () => {
    say('Reading your Kindle books.')
    const token = await pageToken()
    const now = await contents(token, 'Reading the books you have now:', { itemStatusList: ['Active'] })
    const back = new Map<string, Item>()
    let trouble = ''
    const kinds = [
      'Purchase', 'PublicLibraryLending', 'PersonalLending', 'Sample', 'ComicsUnlimited', 'KOLL', 'RFFLending', 'Pottermore', 'Prime',
      'Rental', 'DeviceRegistration', 'FreeTrial', 'KindleUnlimited', 'Comixology', 'Sharing',
    ]
    // The second try names no kinds, in case Amazon has renamed the one we want.
    for (const more of [{ originTypes: kinds }, {}]) {
      if ([...back.values()].some(unlimited)) break
      try {
        const all = await contents(token, 'Looking through the ones you’ve returned:', { itemStatusList: ['Active', 'Expired'], excludeExpiredItemsFor: [], ...more })
        for (const [asin, b] of all) if (!now.has(asin)) back.set(asin, b)
        trouble = ''
      } catch (e) {
        trouble = (e as Error).message
      }
    }
    const row = (b: Item, returned: boolean) => {
      const names = (b.bookProducerDetails || []).filter((p) => /author/i.test(p.role || '') && p.name).map((p) => p.name)
      return {
        asin: b.asin, title: b.title, authors: names.length ? names : (b.authors || '').split(','), originType: b.originType,
        productUrl: b.productImage, readStatus: b.readStatus, returned,
      }
    }
    const held = [...now.values()].filter(unlimited).length
    const gone = [...back.values()].filter(unlimited).length
    offer(
      { from: 'bookshelf', v: 2, items: [...[...now.values()].map((b) => row(b, false)), ...[...back.values()].map((b) => row(b, true))] },
      now.size + (now.size === 1 ? ' book' : ' books') + ' now, ' + held + ' from Kindle Unlimited. ' +
        (gone ? 'Plus ' + gone + (gone === 1 ? ' loan' : ' loans') + ' you’ve returned.'
          : trouble ? 'Amazon wouldn’t list the ones you’ve returned (' + trouble + ').'
          : 'Amazon didn’t list any you’ve returned.'),
    )
  }

  const run = reader ? fromLibrary : fromContents
  run().catch((e) => say("Amazon wouldn't share the list (" + e.message + '). Make sure you are signed in, then try again.'))
}

export const kindleBookmark = () => 'javascript:' + encodeURIComponent(`(${kindleHelper.toString()})()`)
