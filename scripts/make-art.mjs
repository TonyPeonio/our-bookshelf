// Draws every picture and texture the shelf uses. Run `npm run art` after changing anything here.
// Things are drawn small and shown at two or three times the size, so up close they turn out to be little squares.
import fs from 'node:fs'
import path from 'node:path'
import { deflateSync } from 'node:zlib'

const OUT = path.resolve(import.meta.dirname, '../public')
fs.mkdirSync(path.join(OUT, 'art'), { recursive: true })

/* ---------- A very small paint box ---------- */

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const BAYER = [0, 0.5, 0.75, 0.25]

class Pic {
  constructor(w, h) {
    this.w = w
    this.h = h
    this.d = new Uint8Array(w * h * 4)
  }
  put(x, y, c, a = 255) {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    this.d.set([...(typeof c === 'string' ? hex(c) : c), a], (y * this.w + x) * 4)
  }
  has(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.d[(y * this.w + x) * 4 + 3] > 0
  }
  at(x, y) {
    const i = (y * this.w + x) * 4
    return [...this.d.slice(i, i + 3)]
  }
  rect(x, y, w, h, c, a) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, c, a)
  }
  line(x0, y0, x1, y1, c) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
    for (let i = 0; i <= n; i++) this.put(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c)
  }
  poly(points, c) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        let inside = false
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const [xi, yi] = points[i]
          const [xj, yj] = points[j]
          if (yi > y + 0.5 !== yj > y + 0.5 && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) inside = !inside
        }
        if (inside) this.put(x, y, c)
      }
  }
  /** A rounded shape lit from the upper left, in four flat tones. */
  blob(cx, cy, rx, ry, ramp, keep = () => true) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const nx = (x - cx) / rx
        const ny = (y - cy) / ry
        const r = nx * nx + ny * ny
        if (r > 1 || !keep(x, y)) continue
        const light = -nx * 0.45 - ny * 0.75 + Math.sqrt(1 - r) * 0.55
        const step = (light + 0.55) * 2.2 + (BAYER[(x & 1) + (y & 1) * 2] - 0.4) * 0.5
        this.put(x, y, ramp[Math.max(0, Math.min(3, Math.floor(step)))])
      }
  }
  leaf(x, y, angle, length, width, ramp) {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    for (let t = 0; t <= length; t += 0.4) {
      const w = width * Math.sin((Math.PI * Math.min(1, (t + 0.6) / (length + 0.6))) ** 0.9)
      for (let s = -w; s <= w; s += 0.4) {
        const tone = Math.abs(s) < 0.35 ? 1 : s * dx < 0 ? 3 : 2
        this.put(x + dx * t - dy * s, y + dy * t + dx * s, ramp[tone])
      }
    }
  }
  /** Outlines in a darker version of whatever they touch, which reads as soft rather than drawn. */
  outline(amount = 0.55) {
    const edge = []
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.has(x, y)) continue
        const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, j]) => [x + i, y + j]).find(([i, j]) => this.has(i, j))
        if (n) edge.push([x, y, mix(this.at(...n), [38, 26, 34], amount)])
      }
    for (const [x, y, c] of edge) this.put(x, y, c)
    return this
  }
  grid(rows, key, ox = 0, oy = 0) {
    rows.forEach((r, y) => [...r].forEach((ch, x) => key[ch] && this.put(ox + x, oy + y, key[ch])))
    return this
  }
  scaled(n, pad = 0, bg = null) {
    const p = new Pic(this.w * n + pad * 2, this.h * n + pad * 2)
    if (bg) p.rect(0, 0, p.w, p.h, bg)
    for (let y = 0; y < this.h * n; y++)
      for (let x = 0; x < this.w * n; x++) {
        const i = (Math.floor(y / n) * this.w + Math.floor(x / n)) * 4
        const a = this.d[i + 3] / 255
        if (!a) continue
        const under = bg ? p.at(x + pad, y + pad) : null
        const c = [...this.d.slice(i, i + 3)]
        p.put(x + pad, y + pad, under ? mix(under, c, a) : c, under ? 255 : this.d[i + 3])
      }
    return p
  }
  png() {
    const chunk = (type, data) => {
      const body = Buffer.concat([Buffer.from(type), data])
      const out = Buffer.alloc(body.length + 8)
      out.writeUInt32BE(data.length)
      body.copy(out, 4)
      out.writeUInt32BE(crc(body), body.length + 4)
      return out
    }
    const head = Buffer.alloc(13)
    head.writeUInt32BE(this.w)
    head.writeUInt32BE(this.h, 4)
    head.set([8, 6, 0, 0, 0], 8)
    const raw = Buffer.alloc((this.w * 4 + 1) * this.h)
    for (let y = 0; y < this.h; y++) raw.set(this.d.subarray(y * this.w * 4, (y + 1) * this.w * 4), y * (this.w * 4 + 1) + 1)
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(raw, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ])
  }
}
const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})
const crc = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/* ---------- Colours, dark to light ---------- */

const GREEN = ['#33533c', '#4c7548', '#6f9a56', '#a4c26f']
const CLAY = ['#7a4231', '#a05a3e', '#c07850', '#dba074']
const IRON = ['#2f323b', '#474c57', '#69707c', '#969da6']
const GLOW = ['#d07c34', '#f0a848', '#ffd983', '#fff4cf']
const FUR = ['#94562f', '#bd7a42', '#dba161', '#f1c98e']
const CREAM = ['#a99a86', '#cfc1a9', '#ebe0c9', '#fbf5e6']
const RED = ['#7e2f37', '#ab4448', '#cb6459', '#e6948a']
const PLUM = ['#5a4580', '#7d64a8', '#a58cc9', '#d6c5ea']
const WOOD = ['#5e3f28', '#7f5735', '#a27347', '#c39461']
const SOIL = ['#4a3228', '#644536', '#7f5b46', '#9b7558']

const sheet = {}
const save = (name, pic) => {
  sheet[name] = pic
  fs.writeFileSync(path.join(OUT, 'art', name + '.png'), pic.png())
}

/* ---------- Things that live on the shelves ---------- */

function pot(p, cx, top, w, h, ramp) {
  for (let y = 0; y < h; y++) {
    const half = w / 2 - (y / h) * (w * 0.16)
    for (let x = Math.round(-half); x < half; x++) {
      const t = (x + half) / (half * 2)
      p.put(cx + x, top + y, ramp[t < 0.16 ? 2 : t < 0.34 ? 3 : t < 0.72 ? 2 : t < 0.9 ? 1 : 0])
    }
  }
  p.rect(Math.round(cx - w / 2) - 1, top - 1, w + 2, 3, ramp[2])
  p.rect(Math.round(cx - w / 2) - 1, top - 1, Math.round(w / 2), 1, ramp[3])
  p.rect(Math.round(cx + w / 4), top - 1, Math.round(w / 4) + 1, 3, ramp[1])
  p.rect(Math.round(cx - w / 2) + 1, top + 2, w - 2, 1, ramp[0])
}

// The plant grows as the two of you finish books this season.
for (let stage = 0; stage <= 5; stage++) {
  const p = new Pic(38, 50)
  const up = -Math.PI / 2
  const base = 34
  if (stage === 0) p.blob(19, base, 4, 2, SOIL)
  if (stage >= 1) p.line(19, base, 19, base - 3 - stage * 3, GREEN[1])
  if (stage === 1) {
    p.leaf(19, base - 5, up - 0.9, 6, 1.8, GREEN)
    p.leaf(19, base - 5, up + 0.9, 6, 1.8, GREEN)
  }
  if (stage === 2) {
    for (const [dy, a, l] of [[-3, 1.25, 8], [-3, -1.25, 8], [-8, 0.6, 8], [-8, -0.6, 8]]) p.leaf(19, base + dy, up + a, l, 2.1, GREEN)
  }
  if (stage >= 3) {
    const fans = [[-1, 1.75, 11], [-1, -1.75, 11], [-5, 1.25, 13], [-5, -1.25, 13], [-9, 0.75, 14], [-9, -0.75, 14], [-12, 0.28, 13], [-12, -0.28, 13]]
    for (const [dy, a, l] of fans) p.leaf(19, base + dy, up + a, l + Math.min(0, stage - 4) * 2, 2.7, GREEN)
  }
  if (stage === 4) for (const [x, y] of [[10, 17], [19, 9], [28, 16], [23, 21]]) p.blob(x, y, 1.8, 2.2, RED)
  if (stage === 5) {
    for (const [x, y] of [[9, 18], [19, 8], [29, 16], [23, 21], [14, 12]]) {
      for (const [i, j] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) p.blob(x + i, y + j, 1.5, 1.5, ['#b8697d', '#d58a9b', '#ecb0bb', '#f9d8db'])
      p.rect(x, y, 1, 1, '#f3cf6b')
    }
  }
  pot(p, 19, 35, 20, 13, CLAY)
  p.rect(11, 34, 17, 1, SOIL[1])
  save('plant-' + stage, p.outline())
}

for (const lit of [false, true]) {
  const p = new Pic(26, 42)
  for (const [x, y] of [[12, 1], [13, 1], [11, 2], [14, 2], [11, 3], [14, 3], [12, 4], [13, 4]]) p.put(x, y, IRON[2])
  p.rect(10, 5, 6, 2, IRON[2])
  p.rect(7, 7, 12, 2, IRON[1])
  p.rect(7, 7, 6, 1, IRON[3])
  p.rect(4, 9, 18, 2, IRON[2])
  p.rect(4, 9, 9, 1, IRON[3])
  p.rect(5, 11, 16, 22, lit ? '#f7c66a' : '#8fa3a3')
  for (let y = 11; y < 33; y++)
    for (let x = 6; x < 20; x++) {
      const d = Math.hypot((x - 12.5) / 7, (y - 24) / 11)
      if (lit) p.put(x, y, GLOW[d < 0.4 ? 3 : d < 0.75 ? 2 : d < 1.05 ? 1 : 0])
      else p.put(x, y, x + y < 24 ? '#c3d2cf' : x + y < 30 ? '#aebfbd' : '#93a7a7')
    }
  p.rect(11, 27, 4, 6, CREAM[2])
  p.rect(14, 27, 1, 6, CREAM[1])
  p.put(12, 26, '#4a3b34')
  if (lit) for (const [x, y, c] of [[12, 25, 3], [12, 24, 3], [13, 25, 3], [12, 23, 2], [13, 24, 2], [12, 22, 2]]) p.put(x, y, c === 3 ? '#ffffff' : GLOW[3])
  for (const x of [5, 20]) p.rect(x, 11, 1, 22, IRON[1])
  p.rect(12, 11, 1, 11, IRON[1])
  p.rect(4, 33, 18, 2, IRON[2])
  p.rect(3, 35, 20, 3, IRON[1])
  p.rect(3, 35, 11, 1, IRON[2])
  save(lit ? 'lantern-lit' : 'lantern', p.outline())
}

{
  // A little garden under glass. The garden happens to be one cube of it.
  const p = new Pic(36, 46)
  const cx = 18
  const top = 24
  p.poly([[cx - 10, top], [cx, top + 5], [cx, top + 14], [cx - 10, top + 9]], SOIL[1])
  p.poly([[cx, top + 5], [cx + 10, top], [cx + 10, top + 9], [cx, top + 14]], SOIL[2])
  for (const [x, y, c] of [[10, 30, 0], [13, 33, 2], [15, 31, 0], [11, 32, 2], [21, 33, 3], [24, 29, 1], [26, 31, 3], [23, 34, 1], [16, 36, 2]]) p.put(x, y, SOIL[c])
  p.poly([[cx - 10, top], [cx, top - 5], [cx + 10, top], [cx, top + 5]], GREEN[2])
  for (const [x, y] of [[14, 23], [18, 21], [21, 24], [17, 26], [23, 23], [12, 24]]) p.put(x, y, GREEN[3])
  for (let i = 0; i < 10; i++) {
    const deep = [2, 3, 2, 1, 3, 2, 2, 3, 1, 2][i]
    p.rect(cx - 10 + i, top + Math.floor(i / 2), 1, deep, GREEN[1])
    p.rect(cx + i, top + 4 - Math.floor(i / 2), 1, deep, GREEN[2])
  }
  p.line(17, 21, 17, 15, SOIL[1])
  p.blob(17, 13, 5, 4.2, GREEN)
  p.put(22, 20, '#e9b9c4')
  p.put(22, 21, GREEN[1])
  p.put(12, 22, '#f0d272')
  p.outline(0.4)
  // Glass
  for (let y = 4; y < 40; y++) {
    const half = y < 16 ? Math.sqrt(1 - ((16 - y) / 12) ** 2) * 14 : 14
    for (const s of [-1, 1]) p.put(cx - 0.5 + s * half, y, '#dcebe9', 210)
    if (y < 16) for (let x = -half; x <= half; x++) if (!p.has(Math.round(cx + x), y)) p.put(cx + x, y, '#e6f2f0', 46)
    if (y >= 16) for (let x = -13; x <= 13; x++) if (!p.has(cx + x, y)) p.put(cx + x, y, '#e6f2f0', 38)
  }
  p.line(7, 13, 7, 27, '#ffffff')
  p.line(8, 11, 8, 13, '#ffffff')
  p.rect(14, 3, 8, 1, '#dcebe9', 220)
  p.rect(16, 1, 4, 2, WOOD[2])
  p.rect(2, 39, 32, 5, WOOD[1])
  p.rect(2, 39, 32, 1, WOOD[3])
  p.rect(2, 40, 32, 1, WOOD[2])
  p.rect(2, 43, 32, 1, WOOD[0])
  save('garden', p)
}

for (const breath of [0, 1]) {
  const p = new Pic(50, 28)
  p.blob(28, 17 - breath * 0.4, 19, 9.6 + breath * 0.6, FUR)
  for (const [x, y] of [[24, 9], [30, 8], [36, 10]]) {
    p.line(x, y - breath, x + 2, y + 4 - breath, FUR[1])
    p.line(x + 1, y - breath, x + 3, y + 4 - breath, FUR[1])
  }
  // Tail, wrapped round to the front
  for (let t = 0; t <= 1; t += 0.02) p.blob(45 - t * 24, 20 + Math.sin(t * Math.PI) * 3.6, 2.3, 2, FUR)
  for (let t = 0.92; t <= 1.05; t += 0.02) p.blob(45 - t * 24, 20 + Math.sin(t * Math.PI) * 3.6, 2.2, 1.9, CREAM)
  p.poly([[4, 15], [5, 5], [11, 10]], FUR[2])
  p.poly([[13, 9], [19, 5], [20, 15]], FUR[1])
  p.poly([[6, 12], [6, 8], [9, 11]], '#e6a79a')
  p.blob(12, 16, 9, 7.4, FUR)
  p.blob(12, 20, 5, 3, CREAM)
  for (const x of [7, 14]) {
    p.put(x, 16, '#5a3524')
    p.put(x + 1, 17, '#5a3524')
    p.put(x + 2, 17, '#5a3524')
    p.put(x + 3, 16, '#5a3524')
  }
  p.rect(11, 18, 2, 1, '#c9756a')
  p.line(11, 10, 11, 12, FUR[1])
  p.line(13, 10, 13, 12, FUR[1])
  save('cat-' + breath, p.outline())
}

{
  const p = new Pic(26, 26)
  pot(p, 13, 15, 16, 10, ['#4d6670', '#6a8790', '#8eaab0', '#b9ced0'])
  p.rect(7, 14, 13, 1, GREEN[1])
  p.rect(11, 9, 3, 5, CREAM[2])
  p.rect(13, 9, 1, 5, CREAM[1])
  p.rect(18, 11, 2, 3, CREAM[2])
  p.blob(12, 7, 6.5, 5, RED, (_, y) => y <= 9)
  p.blob(18.5, 10.5, 3.2, 2.6, RED, (_, y) => y <= 11)
  for (const [x, y] of [[10, 4], [14, 6], [8, 7], [18, 9]]) p.put(x, y, CREAM[3])
  save('mushrooms', p.outline())
}

{
  const p = new Pic(28, 30)
  const shard = (x, y, w, h, lean) => {
    p.poly([[x - w, y], [x - w + lean, y - h + 4], [x + lean, y - h], [x + lean, y]], PLUM[2])
    p.poly([[x + lean, y - h], [x + w + lean, y - h + 4], [x + w, y], [x, y]], PLUM[1])
    p.line(x - w + lean + 1, y - h + 5, x - w + 1, y - 2, PLUM[3])
  }
  shard(8, 25, 3, 12, -3)
  shard(20, 25, 3, 14, 3)
  shard(14, 25, 4, 22, 0)
  p.blob(14, 26, 11, 3.4, ['#5d6066', '#7c8085', '#9da0a3', '#c0c1c0'])
  save('crystal', p.outline())
}

{
  const p = new Pic(24, 22)
  p.rect(4, 5, 13, 14, '#7f9fb0')
  p.rect(4, 5, 3, 14, '#a5c0cb')
  p.rect(14, 5, 3, 14, '#5f7e91')
  p.rect(5, 19, 11, 1, '#5f7e91')
  p.rect(4, 11, 13, 2, CREAM[2])
  p.rect(14, 11, 3, 2, CREAM[1])
  p.rect(5, 5, 11, 1, '#7a4c30')
  for (const [x, y] of [[17, 8], [18, 8], [19, 8], [20, 9], [20, 10], [20, 11], [20, 12], [19, 13], [18, 14], [17, 14]]) {
    p.put(x, y, '#5f7e91')
    p.put(x, y + 1, '#7f9fb0')
  }
  save('mug', p.outline())
}

{
  // Keeps very still for a hen.
  const p = new Pic(28, 28)
  p.blob(14, 15, 9, 6.6, CREAM)
  p.blob(21, 9, 4.2, 4.6, CREAM)
  p.poly([[2, 6], [9, 10], [8, 17], [4, 14]], CREAM[2])
  p.blob(12, 15, 5, 3.4, [CREAM[0], CREAM[0], CREAM[1], CREAM[2]])
  p.rect(20, 3, 2, 2, RED[2])
  p.rect(22, 4, 2, 1, RED[1])
  p.rect(18, 4, 2, 1, RED[1])
  p.rect(25, 9, 2, 2, '#e0a13f')
  p.rect(23, 12, 2, 2, RED[2])
  p.put(22, 8, '#33272a')
  p.rect(11, 21, 1, 3, '#c98f3b')
  p.rect(16, 21, 1, 3, '#c98f3b')
  p.rect(6, 24, 16, 2, WOOD[2])
  p.rect(6, 25, 16, 1, WOOD[1])
  save('hen', p.outline())
}

/* ---------- The little charm each reader picks ---------- */

const CHARMS = {
  leaf: [{ g: '#79a35c', l: '#b4d081', G: '#507a48', b: '#7f5735' },
    ['.........gg.', '......ggggG.', '....gglgggG.', '...glggggGG.', '..gglgggGG..', '..glggggG...', '.gglgggGG...', '.glggggG....', '.gggggG.....', '.bgGG.......', 'b...........', '............']],
  mushroom: [{ r: '#cb5f55', R: '#a04046', w: '#fbf5e6', c: '#f0e4cb', C: '#cbb999' },
    ['............', '....rrrr....', '..rrwwrrrr..', '.rrrwrrrwrR.', '.rrrrrrrrrR.', '.rwrrrwrrRR.', '..RRRRRRRR..', '....cccC....', '....cccC....', '....cccC....', '.....cC.....', '............']],
  star: [{ y: '#f0c755', Y: '#cf9a35', w: '#fdeaa8' },
    ['.....yy.....', '.....wy.....', '....ywyy....', '....wyyy....', 'yywwyyyyyyyY', '.yyyyyyyyyY.', '..yyyyyyyY..', '...yyyyyY...', '..yyyyyyyY..', '..yyyYYyyY..', '.yyY....YyY.', '.Y........Y.']],
  acorn: [{ b: '#8a6038', B: '#64442b', n: '#cd934f', l: '#eabf7e', N: '#a06b38' },
    ['......b.....', '.....bb.....', '..bbBbBbBb..', '.bBbBbBbBbB.', '.BBBBBBBBBB.', '..nnnnnnnN..', '..nlnnnnnN..', '..nlnnnnnN..', '...nnnnnN...', '....nnnN....', '.....nN.....', '............']],
  shell: [{ s: '#f0cdb4', S: '#cf9a86', w: '#fbeade' },
    ['............', '....wsss....', '..sSwsSsSs..', '.wsSssSssSs.', '.wsSssSssSs.', '.sSsSssSsSs.', '..sSsSSsSs..', '..ssSSsSss..', '...sSssSs...', '....sSSs....', '...SSssSS...', '............']],
  flower: [{ p: '#dd93a8', P: '#b9667f', y: '#f0c755', g: '#5f8f4e' },
    ['............', '...pp..pp...', '..pppPpppp..', '..ppppppPp..', '...ppyypp...', '..pppyyppP..', '..ppPppPpP..', '...pP..PP...', '.....g......', '..g..g.gg...', '...ggggg....', '.....g......']],
  moon: [{ m: '#f1e3ae', M: '#cdb673' },
    ['....mmmm....', '..mmmmMM....', '.mmmM.......', '.mmM........', 'mmmM........', 'mmM.........', 'mmM.........', 'mmmM........', '.mmM......m.', '.mmmMM..mmM.', '..mmmmmmmM..', '....mmMM....']],
  berry: [{ r: '#c4505c', R: '#93343f', w: '#f3b9b4', g: '#5f8f4e', G: '#44693d' },
    ['......g.....', '...ggg.gg...', '....gggg....', '..rrrGGrrr..', '.rrwrrrrrrR.', '.rwrrrrwrrR.', '.rrrrrrrrRR.', '..rrrwrrrR..', '..rrrrrrRR..', '...rrrrRR...', '....rrRR....', '............']],
}
for (const [name, [key, rows]] of Object.entries(CHARMS)) save('charm-' + name, new Pic(12, 12).grid(rows, key))

/* ---------- Textures: see-through, so they work on any colour, day or night ---------- */

{
  // Wood grain: long streaks that wrap around, so a plank can be any length.
  const p = new Pic(160, 32)
  const r = rng(24)
  for (let y = 0; y < 32; y++) {
    let x = 0
    const line = r()
    while (x < 160) {
      const run = 5 + Math.floor(r() * 26)
      const v = line * 0.5 + r() * 0.5
      const dark = v < 0.45
      const a = dark ? 10 + r() * 24 : r() * 20
      for (let i = 0; i < run && x < 160; i++, x++) p.put(x, y, dark ? [40, 20, 10] : [255, 235, 200], a)
    }
  }
  for (let k = 0; k < 3; k++) {
    const kx = Math.floor(r() * 140) + 10
    const ky = 5 + Math.floor(r() * 22)
    p.rect(kx, ky, 4, 2, [40, 20, 10], 60)
    p.rect(kx - 2, ky - 1, 8, 1, [40, 20, 10], 34)
    p.rect(kx - 2, ky + 2, 8, 1, [40, 20, 10], 34)
  }
  save('grain', p)
}
{
  const p = new Pic(32, 32)
  const r = rng(7)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.put(x, y, r() < 0.5 ? [20, 12, 20] : [255, 245, 225], r() * 24)
  save('cloth', p)
}
{
  // Wallpaper sprigs
  const p = new Pic(56, 56)
  const sprig = ['...l...', '..lll..', '...l...', '.l.s.l.', '.ll.ll.', '..lsl..', '...s...', '...s...']
  for (const [ox, oy] of [[6, 8], [34, 36]]) sprig.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && p.put(ox + x, oy + y, [255, 255, 245], ch === 'l' ? 40 : 26)))
  for (const [x, y] of [[37, 11], [9, 39]]) p.rect(x, y, 1, 1, [255, 255, 245], 36)
  save('wall', p)
}

/* ---------- The app icon: four books, two ribbons ---------- */

{
  const p = new Pic(36, 36)
  const bg = '#a9bcab'
  p.rect(0, 0, 36, 36, bg)
  const book = (x, y, w, c, light, band) => {
    p.rect(x, y, w, 26 - y, c)
    p.rect(x, y, 1, 26 - y, light)
    p.rect(x, y + 3, w, 1, band)
    p.rect(x, 22, w, 1, band)
  }
  book(7, 9, 6, '#a9474f', '#cb6459', '#eccf8d')
  book(13, 12, 5, '#4c7548', '#6f9a56', '#d9c58c')
  book(18, 8, 6, '#3f6077', '#5f8197', '#eccf8d')
  book(24, 11, 5, '#c98a3c', '#e2ad62', '#7f5735')
  p.rect(4, 26, 28, 3, WOOD[2])
  p.rect(4, 26, 28, 1, WOOD[3])
  p.rect(4, 28, 28, 1, WOOD[0])
  p.rect(9, 27, 2, 5, '#d9a93a')
  p.rect(20, 27, 2, 5, '#d9a93a')
  p.rect(26, 27, 2, 5, '#b4475a')
  fs.writeFileSync(path.join(OUT, 'icon-512.png'), p.scaled(14, 4, bg).png())
  fs.writeFileSync(path.join(OUT, 'icon-192.png'), p.scaled(5, 6, bg).png())
  fs.writeFileSync(path.join(OUT, 'apple-touch-icon.png'), p.scaled(5, 0, bg).png())
  sheet.icon = p
}

/* ---------- One picture of everything, for checking ---------- */

if (process.argv[2]) {
  const names = Object.keys(sheet)
  const p = new Pic(8 * 170, Math.ceil(names.length / 8) * 160)
  p.rect(0, 0, p.w, p.h, '#8d9f94')
  names.forEach((n, i) => {
    const s = sheet[n].scaled(sheet[n].w > 100 ? 1 : 3, 0)
    for (let y = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++) {
        const [px, py] = [(i % 8) * 170 + 6 + x, Math.floor(i / 8) * 160 + 4 + y]
        const a = s.d[(y * s.w + x) * 4 + 3] / 255
        if (a && px < p.w && py < p.h) p.put(px, py, mix(p.at(px, py), s.at(x, y), a))
      }
  })
  fs.writeFileSync(process.argv[2], p.png())
}
console.log(`Drew ${Object.keys(sheet).length} pictures.`)
