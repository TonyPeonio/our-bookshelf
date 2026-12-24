/**
 * The Kindle helper: a bookmark you click on read.amazon.com while signed in.
 * It asks Amazon for your own list, the same way that page does, and puts it on your clipboard.
 * It has to be completely self-contained, because it is turned into the text of a bookmark.
 */
export function kindleHelper() {
  const D = document
  const old = D.getElementById('shelf-helper')
  if (old) old.remove()
  if (!/^read\.amazon\./.test(location.hostname)) {
    alert('Open read.amazon.com/kindle-library, sign in, then click this bookmark again.')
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
  const run = async () => {
    say('Reading your Kindle library.')
    const items = await list('')
    // Amazon renamed Kindle Unlimited to Kindle+ in October 2026, so look for either name.
    let ku = items.filter((b) => /unlimited|kindle.?(plus|\+)/i.test(b.originType || '')).map((b) => b.asin)
    for (const name of ['KINDLE_UNLIMITED', 'KINDLE_PLUS']) {
      if (ku.length) break
      // Fall back to asking for only those, unless Amazon ignored that and sent everything.
      const some = await list('&originType=' + name).catch(() => [])
      if (some.length < items.length) ku = some.map((b) => b.asin)
    }
    const text = JSON.stringify({ from: 'bookshelf', v: 1, items, ku })
    say(items.length + ' books, ' + ku.length + ' from Kindle Unlimited.')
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
  run().catch((e) => say("Amazon wouldn't share the list (" + e.message + '). Make sure you are signed in, then try again.'))
}

export const kindleBookmark = () => 'javascript:' + encodeURIComponent(`(${kindleHelper.toString()})()`)
