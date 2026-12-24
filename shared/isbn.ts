function checkDigit13(first12: string): string {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1)
  return String((10 - (sum % 10)) % 10)
}

/** Any written ISBN-10 or ISBN-13 becomes a valid 13-digit one, or null. */
export function toIsbn13(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  let s = String(raw)
    .replace(/[^\dXx]/g, '')
    .toUpperCase()
  // Spreadsheets drop the leading zero of an ISBN-10 stored as a number.
  if (/^\d{8}[\dX]$/.test(s)) s = '0' + s
  if (/^97[89]\d{10}$/.test(s)) return checkDigit13(s.slice(0, 12)) === s[12] ? s : null
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0
    for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : Number(s[i])) * (10 - i)
    if (sum % 11 !== 0) return null
    const first12 = '978' + s.slice(0, 9)
    return first12 + checkDigit13(first12)
  }
  return null
}
