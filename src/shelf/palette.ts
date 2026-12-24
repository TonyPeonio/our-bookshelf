import { hash } from '../../shared/match.ts'

/** Book cloth. Everything on the shelf is one of these, so any mix of covers sits together calmly. */
export const CLOTHS: Record<string, { cloth: string; foil: string }> = {
  barn: { cloth: '#8f3d3f', foil: '#efd8a6' },
  brick: { cloth: '#a85a45', foil: '#f7e6c4' },
  clay: { cloth: '#bd7a55', foil: '#fdf0d5' },
  pumpkin: { cloth: '#c98443', foil: '#3c2418' },
  honey: { cloth: '#d3a448', foil: '#43291a' },
  straw: { cloth: '#dcc284', foil: '#4c3424' },
  cream: { cloth: '#e6d9ba', foil: '#5a4030' },
  olive: { cloth: '#8b8a4a', foil: '#fbf3d2' },
  sage: { cloth: '#93a57e', foil: '#24331f' },
  moss: { cloth: '#66804a', foil: '#f7efc9' },
  pine: { cloth: '#3f5d44', foil: '#e6d59b' },
  fern: { cloth: '#4f7a5c', foil: '#f5efd0' },
  lagoon: { cloth: '#3f7878', foil: '#f3ead0' },
  mist: { cloth: '#9dbab8', foil: '#23393c' },
  sky: { cloth: '#7ba0b8', foil: '#182b39' },
  slate: { cloth: '#566c7d', foil: '#f0e6cc' },
  navy: { cloth: '#344863', foil: '#e8d197' },
  night: { cloth: '#2f3145', foil: '#d9c48e' },
  bluebell: { cloth: '#6476a8', foil: '#fbf2d8' },
  heather: { cloth: '#7c6590', foil: '#f8ebd3' },
  plum: { cloth: '#5f3f57', foil: '#edcfa0' },
  rose: { cloth: '#c18188', foil: '#3e1c25' },
  cocoa: { cloth: '#6b4a38', foil: '#ecd3a0' },
  ink: { cloth: '#3a3432', foil: '#d8c08a' },
  stone: { cloth: '#a29a8c', foil: '#2e2823' },
}
const NAMES = Object.keys(CLOTHS)

type Lab = [number, number, number]

function oklab(r: number, g: number, b: number): Lab {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
const fromHex = (h: string): Lab => oklab(...([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Lab))
const LABS = NAMES.map((n) => fromHex(CLOTHS[n].cloth))

export function nearestCloth(r: number, g: number, b: number): string {
  const [L, A, B] = oklab(r, g, b)
  let best = 0
  let dist = Infinity
  LABS.forEach(([l, a, bb], i) => {
    // Hue matters more than lightness: a pale blue cover should still read as blue.
    const d = (L - l) ** 2 * 0.5 + ((A - a) ** 2 + (B - bb) ** 2) * 2.4
    if (d < dist) [best, dist] = [i, d]
  })
  return NAMES[best]
}

/** The colour a cover is mostly remembered by: common, but favouring colour over grey. */
export function clothFromPixels(px: Uint8ClampedArray): string {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]]
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bin.n++
    bin.r += r
    bin.g += g
    bin.b += b
    bins.set(key, bin)
  }
  let best = { score: 0, c: [120, 100, 90] as Lab }
  for (const { n, r, g, b } of bins.values()) {
    const c: Lab = [r / n, g / n, b / n]
    const [, A, B] = oklab(...c)
    const score = n * (0.25 + Math.min(1, Math.hypot(A, B) * 7))
    if (score > best.score) best = { score, c }
  }
  return nearestCloth(...best.c)
}

/** How different two cloths look. Black and white would be 1 apart. */
export const apart = (a: string, b: string): number => {
  const [x, y] = [LABS[NAMES.indexOf(a)], LABS[NAMES.indexOf(b)]]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

export const clothFor = (b: { spine: string | null; title: string; authors: string; set?: { cloth: string } | null }): string =>
  b.set ? b.set.cloth : b.spine && CLOTHS[b.spine] ? b.spine : NAMES[hash(b.title + b.authors) % NAMES.length]

export const clothOrder = (name: string): number => {
  const [L, A, B] = LABS[NAMES.indexOf(name)] ?? [0, 0, 0]
  const chroma = Math.hypot(A, B)
  // Greys and creams go last, the rest run round the colour wheel starting at red.
  return chroma < 0.03 ? 10 - L : ((Math.atan2(B, A) - 0.2 + Math.PI * 2) % (Math.PI * 2)) + (1 - L) * 0.01
}
