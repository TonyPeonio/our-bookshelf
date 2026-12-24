// Draws the world on squared paper: `npm run map`. The shapes are Natural Earth's, which are in the public domain.
// Every country becomes the outline of the squares it covers, and gets at least one square however small it is.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { COUNTRIES, countryCode } from '../shared/countries.ts'

const world = JSON.parse(fs.readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-50m.json'), 'utf8'))
const COLUMNS = 336
const TOP = 83.7
const BOTTOM = -56
/** Where the map is cut in two: down the Bering Strait, so no country is. */
const MIDDLE = 11

/* ---------- Which country is which ---------- */

const SHORT = {
  'Marshall Is.': 'MH', 'N. Mariana Is.': 'MP', 'U.S. Virgin Is.': 'VI', 'S. Geo. and the Is.': 'GS', 'Br. Indian Ocean Ter.': 'IO', 'Pitcairn Is.': 'PN',
  'Falkland Is.': 'FK', 'Cayman Is.': 'KY', 'British Virgin Is.': 'VG', 'Turks and Caicos Is.': 'TC', 'S. Sudan': 'SS', Somaliland: 'SO', 'Solomon Is.': 'SB',
  'St. Vin. and Gren.': 'VC', 'Cook Is.': 'CK', 'W. Sahara': 'EH', 'Wallis and Futuna Is.': 'WF', 'St-Martin': 'MF', 'St-Barthélemy': 'BL', 'Fr. Polynesia': 'PF',
  'Fr. S. Antarctic Lands': 'TF', Åland: 'AX', 'Eq. Guinea': 'GQ', 'Dominican Rep.': 'DO', 'Faeroe Is.': 'FO', 'N. Cyprus': 'CY', 'Dem. Rep. Congo': 'CD',
  'Central African Rep.': 'CF', 'Bosnia and Herz.': 'BA', 'Indian Ocean Ter.': 'CX', 'Heard I. and McDonald Is.': 'HM', 'Ashmore and Cartier Is.': 'AU',
  'Antigua and Barb.': 'AG', 'Siachen Glacier': 'IN',
}
/** Parts of France and the Netherlands far from home, which have codes of their own. */
const FAR = { FR: [['GF', -53, 4], ['GP', -61.5, 16.2], ['MQ', -61, 14.6], ['RE', 55.5, -21.1], ['YT', 45.2, -12.8]], NL: [['BQ', -68.3, 12.2]] }

/* ---------- Unpacking the shapes ---------- */

const { scale, translate } = world.transform
const arcs = world.arcs.map((arc) => {
  let x = 0
  let y = 0
  return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]])
})
/** Shapes that cross the date line jump from one side of the world to the other. This walks them on past 180 instead. */
const ring = (list) => {
  let shift = 0
  const points = list.flatMap((i) => (i < 0 ? [...arcs[~i]].reverse() : arcs[i]))
  return points.map(([x, y], i) => {
    const step = i ? x - points[i - 1][0] : 0
    if (Math.abs(step) > 180) shift -= Math.sign(step) * 360
    return [x + shift, y]
  })
}
const shapes = world.objects.countries.geometries.flatMap((g) => {
  const name = g.properties.name
  if (name === 'Antarctica') return []
  const code = SHORT[name] ?? countryCode(name)
  if (!code) throw new Error('Which country is ' + name + '?')
  const parts = (g.type === 'Polygon' ? [g.arcs] : g.arcs).map((rings) => rings.map(ring))
  return parts.map((rings) => {
    const mean = [0, 1].map((k) => rings[0].reduce((n, p) => n + p[k], 0) / rings[0].length)
    const away = ([, x, y]) => Math.hypot(mean[0] - x, mean[1] - y)
    const far = FAR[code]?.filter((f) => away(f) < 4).sort((a, b) => away(a) - away(b))[0]
    const lons = rings[0].map((p) => p[0])
    return { code: far?.[0] ?? code, rings, mean, size: (Math.max(...lons) - Math.min(...lons)) * rings[0].length }
  })
})

/* ---------- Flattening the globe (Equal Earth, so no country looks bigger than it is) ---------- */

const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796]
const M = Math.sqrt(3) / 2
const RAD = Math.PI / 180
const height = (t) => t * (A1 + A2 * t ** 2 + t ** 6 * (A3 + A4 * t ** 2))
const slope = (t) => A1 + 3 * A2 * t ** 2 + t ** 6 * (7 * A3 + 9 * A4 * t ** 2)
const bend = (lat) => Math.asin(M * Math.sin(lat * RAD))
const stretch = (t) => Math.cos(t) / (M * slope(t))
const turn = (lon) => ((((lon - MIDDLE + 180) % 360) + 360) % 360) - 180
const HALF = Math.PI * stretch(0)
const cell = (2 * HALF) / COLUMNS
const top = height(bend(TOP))
const ROWS = Math.ceil((top - height(bend(BOTTOM))) / cell)
const place = ([lon, lat]) => {
  const t = bend(lat)
  return [Math.floor((turn(lon) * RAD * stretch(t) + HALF) / cell), Math.floor((top - height(t)) / cell)]
}
/** The latitude of a height on the map, found by closing in on it. */
const unbend = (y) => {
  let t = y / A1
  for (let i = 0; i < 12; i++) t -= (height(t) - y) / slope(t)
  return t
}

/* ---------- Colouring in the squares ---------- */

const FINE = 5
const votes = Array.from({ length: ROWS * COLUMNS }, () => new Map())
for (let r = 0; r < ROWS * FINE; r++) {
  const t = unbend(top - ((r + 0.5) / FINE) * cell)
  const lat = Math.asin(Math.max(-1, Math.min(1, Math.sin(t) / M))) / RAD
  const wide = stretch(t)
  for (const { code, rings } of shapes) {
    const crossings = rings.flatMap((pts) =>
      pts.flatMap(([x1, y1], i) => {
        const [x2, y2] = pts[(i + 1) % pts.length]
        return y1 > lat !== y2 > lat ? [x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1)] : []
      }),
    ).sort((a, b) => a - b)
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      // Step along the row in small, even paces, so a stretch across the edge of the map needs no special care.
      const pace = cell / FINE / wide / RAD
      const first = Math.ceil(crossings[i] / pace - 0.5)
      for (let k = first; (k + 0.5) * pace < crossings[i + 1]; k++) {
        const col = Math.floor((turn((k + 0.5) * pace) * RAD * wide + HALF) / cell)
        if (col < 0 || col >= COLUMNS) continue
        const v = votes[Math.floor(r / FINE) * COLUMNS + col]
        v.set(code, (v.get(code) ?? 0) + 1)
      }
    }
  }
}
const owner = votes.map((v) => {
  const [best] = [...v].sort((a, b) => b[1] - a[1])
  return best && [...v.values()].reduce((a, b) => a + b, 0) >= (FINE * FINE) * 0.42 ? best[0] : null
})
const counted = (code) => owner.reduce((n, o) => n + (o === code ? 1 : 0), 0)
const codes = [...new Set(shapes.map((s) => s.code))].sort()
for (const code of codes) {
  if (counted(code)) continue
  // Too small to win a square. It gets the one it is in, or the nearest that isn't another small country's last.
  const biggest = shapes.filter((s) => s.code === code).sort((a, b) => b.size - a.size)[0]
  const [x, y] = place(biggest.mean)
  const near = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]
  const spot = near.map(([dx, dy]) => (y + dy) * COLUMNS + x + dx).find((i) => i >= 0 && i < owner.length && (!owner[i] || counted(owner[i]) > 3))
  if (spot === undefined) throw new Error('No room for ' + code)
  owner[spot] = code
}

/* ---------- Tracing round them ---------- */

const at = (x, y) => (x < 0 || y < 0 || x >= COLUMNS || y >= ROWS ? null : owner[y * COLUMNS + x])
function outline(code) {
  // Every side between a square of this country and one that isn't, walked with the country on the right.
  const sides = new Map()
  const add = (x1, y1, x2, y2) => {
    const key = x1 + ',' + y1
    sides.set(key, [...(sides.get(key) ?? []), [x2, y2]])
  }
  owner.forEach((o, i) => {
    if (o !== code) return
    const [x, y] = [i % COLUMNS, Math.floor(i / COLUMNS)]
    if (at(x, y - 1) !== code) add(x, y, x + 1, y)
    if (at(x + 1, y) !== code) add(x + 1, y, x + 1, y + 1)
    if (at(x, y + 1) !== code) add(x + 1, y + 1, x, y + 1)
    if (at(x - 1, y) !== code) add(x, y + 1, x, y)
  })
  let d = ''
  for (const [start] of sides) {
    while (sides.get(start)?.length) {
      let [x, y] = start.split(',').map(Number)
      d += `M${x} ${y}`
      let run = [0, 0]
      const flush = () => {
        if (run[0]) d += 'h' + run[0]
        if (run[1]) d += 'v' + run[1]
        run = [0, 0]
      }
      do {
        const [nx, ny] = sides.get(x + ',' + y).pop()
        const [dx, dy] = [nx - x, ny - y]
        if ((dx && run[1]) || (dy && run[0])) flush()
        run = [run[0] + dx, run[1] + dy]
        ;[x, y] = [nx, ny]
      } while (x + ',' + y !== start)
      flush()
      d += 'z'
    }
  }
  return d
}
/** The middle of a country's biggest piece: the square of its own nearest to the average. */
function heart(code) {
  const left = new Set(owner.flatMap((o, i) => (o === code ? [i] : [])))
  let best = []
  while (left.size) {
    const piece = [left.values().next().value]
    left.delete(piece[0])
    for (const i of piece) {
      for (const j of [i - 1, i + 1, i - COLUMNS, i + COLUMNS]) if (left.delete(j)) piece.push(j)
    }
    if (piece.length > best.length) best = piece
  }
  const xy = best.map((i) => [(i % COLUMNS) + 0.5, Math.floor(i / COLUMNS) + 0.5])
  const mean = [0, 1].map((k) => xy.reduce((n, p) => n + p[k], 0) / xy.length)
  return xy.sort((a, b) => Math.hypot(a[0] - mean[0], a[1] - mean[1]) - Math.hypot(b[0] - mean[0], b[1] - mean[1]))[0]
}

const lands = Object.fromEntries(codes.map((code) => [code, [outline(code), ...heart(code), counted(code)]]))
const lines = Object.entries(lands).map(([code, land]) => `"${code}":${JSON.stringify(land)}`)
const file = `{"width":${COLUMNS},"height":${ROWS},"lands":{\n${lines.join(',\n')}\n}}\n`
fs.mkdirSync(new URL('../src/looking', import.meta.url), { recursive: true })
fs.writeFileSync(new URL('../src/looking/world.json', import.meta.url), file)
console.log(`${codes.length} countries on ${COLUMNS} by ${ROWS} squares, ${Math.round(file.length / 1024)} KB`)
console.log('Not drawn: ' + COUNTRIES.filter((c) => !lands[c]).join(' '))
