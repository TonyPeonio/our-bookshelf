const COVER_HOSTS = /^(covers\.openlibrary\.org|books\.google\.com|(.+\.)?media-amazon\.com|images-[a-z]+\.ssl-images-amazon\.com|(.+\.)?od-cdn\.com)$/

/** Covers only come from places that are known to host covers. The page's own rules in vite.config.ts agree. */
export function safeCoverUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    if (u.protocol === 'http:') u.protocol = 'https:'
    return u.protocol === 'https:' && COVER_HOSTS.test(u.hostname) ? u.href : null
  } catch {
    return null
  }
}

/** Open Library lets other sites read its pictures, which is what matching a spine to a cover needs. */
export const readable = (url: string) => url.startsWith('https://covers.openlibrary.org/')

/** Open Library otherwise answers a missing cover with a blank pixel. */
export const coverSrc = (url: string | null, size: 'M' | 'L' = 'L') =>
  url && readable(url) ? url.replace(/-L\.jpg$/, `-${size}.jpg`) + '?default=false' : url
