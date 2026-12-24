import { useEffect, useRef } from 'react'
import { seasonOf, type Light, type Season } from '../season.ts'

const W = 104
const H = 72
type Rgb = [number, number, number]
const rgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb

/** Sky from top to bottom, by hour. The hours in between are blended. */
const SKIES: [hour: number, top: string, middle: string, low: string, light: number][] = [
  [0, '#1c2440', '#27325a', '#3a4570', 0],
  [5, '#2a3358', '#5a5a86', '#c58f88', 0.15],
  [7, '#8fb4cf', '#c9d8d6', '#f5d9b0', 0.75],
  [10, '#8fc0dc', '#b5d8e2', '#dcebe4', 1],
  [16, '#92bdd6', '#c0d8dc', '#f0e2c4', 1],
  [18, '#6f86b0', '#d79a8c', '#f4c078', 0.6],
  [20, '#333c66', '#6b5c88', '#b77c82', 0.2],
  [22, '#1c2440', '#27325a', '#3a4570', 0],
  [24, '#1c2440', '#27325a', '#3a4570', 0],
]
const LAND: Record<Season, { far: string; near: string; ground: string; tree: [string, string, string] }> = {
  spring: { far: '#9dbf9a', near: '#7fae6c', ground: '#93c06c', tree: ['#c97f98', '#e2a3b4', '#f4cbd3'] },
  summer: { far: '#8bb58f', near: '#639a5a', ground: '#7fb255', tree: ['#3f6f45', '#5a9150', '#86b562'] },
  autumn: { far: '#b9a878', near: '#a88a4c', ground: '#bfa050', tree: ['#9c4f2c', '#c97a38', '#e3a94e'] },
  winter: { far: '#b9c9d6', near: '#cfdbe3', ground: '#eaf1f4', tree: ['#4b6b66', '#6f8d86', '#dfe9ec'] },
}

function skyAt(hour: number) {
  const i = Math.max(1, SKIES.findIndex(([h]) => h > hour))
  const [a, b] = [SKIES[i - 1], SKIES[i]]
  const t = (hour - a[0]) / (b[0] - a[0])
  const [top, middle, low] = [1, 2, 3].map((k) => mix(rgb(a[k] as string), rgb(b[k] as string), t))
  return { top, middle, low, light: a[4] + (b[4] - a[4]) * t }
}

const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453
  return x - Math.floor(x)
}
const DITHER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16)

/** The real time, unless Settings asks for a day or evening it isn't. */
function hourFor(light: Light, d = new Date()) {
  const hour = d.getHours() + d.getMinutes() / 60
  const isDay = hour >= 7 && hour < 18
  return (light === 'day') === isDay ? hour : light === 'day' ? 11 : 20.4
}

function paintScene(img: ImageData, hour: number, season: Season) {
  const { top, middle, low, light } = skyAt(hour)
  const land = LAND[season]
  const night = rgb('#232a48')
  const lit = (c: string) => mix(night, rgb(c), 0.22 + light * 0.78)
  const put = (x: number, y: number, c: Rgb) => {
    x |= 0
    y |= 0
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const i = (y * W + x) * 4
    img.data[i] = c[0]
    img.data[i + 1] = c[1]
    img.data[i + 2] = c[2]
    img.data[i + 3] = 255
  }
  const block = (x: number, y: number, w: number, h: number, c: Rgb) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c)
  }

  // Sky, in ten soft bands
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const t = Math.floor((y / 52) * 10 + DITHER[(x & 3) + (y & 3) * 4]) / 10
      put(x, y, t < 0.5 ? mix(top, middle, t * 2) : mix(middle, low, Math.min(1, t * 2 - 1)))
    }
  if (light < 0.35)
    for (let n = 0; n < 34; n++) put(noise(n) * W, noise(n + 50) * 38, mix(rgb('#fff6d8'), top, 0.15 + noise(n + 90) * 0.5 + light))
  const day = hour > 6 && hour < 19
  const along = day ? (hour - 6) / 13 : ((hour + 5) % 24) / 11
  const [sx, sy] = [10 + along * 84, 40 - Math.sin(Math.PI * Math.min(1, along)) * 30]
  const orb = day ? rgb('#fff0bd') : rgb('#f4eccb')
  for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 22) put(sx + x, sy + y, !day && x > 0 && y < 2 && x * x + y * y < 12 ? mix(orb, rgb('#d9cfa6'), 0.5) : orb)

  // Hills
  const hill = (base: number, size: number, step: number, c: string) => {
    for (let x = 0; x < W; x++) {
      const y = base - Math.sin(x * step + base) * size - Math.sin(x * step * 2.3) * size * 0.4
      for (let j = Math.round(y); j < H; j++) put(x, j, lit(c))
    }
  }
  hill(46, 5, 0.05, land.far)
  hill(53, 3.5, 0.07, land.near)
  hill(61, 1.6, 0.05, land.ground)

  const pine = (x: number, y: number, s: number) => {
    block(x - 1, y - 2, 2, 3, lit('#5e4331'))
    for (let i = 0; i < s; i++) {
      const w = Math.ceil(((i % 4) + 1 + i * 0.45) * 0.9)
      block(x - w, y - s - 2 + i, w * 2, 1, lit(i % 4 === 0 && season === 'winter' ? '#e8f0f3' : i % 4 < 2 ? '#5d8a6a' : '#456c55'))
    }
  }
  const tree = (x: number, y: number, r: number) => {
    block(x - 1, y - 7, 2, 8, lit('#6a4a35'))
    for (let j = -r; j <= r; j++)
      for (let i = -r - 1; i <= r + 1; i++)
        if ((i * i) / ((r + 1) * (r + 1)) + (j * j) / (r * r) <= 1) put(x + i, y - 7 - r + j + 2, lit(land.tree[i + j * 1.3 < -r * 0.5 ? 2 : i + j < r * 0.5 ? 1 : 0]))
  }
  pine(10, 57, 13)
  pine(20, 59, 10)
  pine(97, 57, 12)
  tree(78, 62, 7)
  tree(90, 64, 5)

  // Someone else's cosy evening
  block(43, 53, 16, 9, lit('#d9c3a0'))
  block(43, 53, 16, 1, lit('#b79f7c'))
  for (let i = 0; i < 6; i++) block(41 + i, 52 - i, 20 - i * 2, 1, lit(season === 'winter' && i > 1 ? '#f2f6f8' : i % 2 ? '#a4584a' : '#94493f'))
  block(54, 44, 3, 5, lit('#8c7a6c'))
  block(49, 56, 4, 6, lit('#7a5136'))
  const glow = light < 0.65 ? rgb('#ffd27a') : lit('#8fb0b8')
  block(45, 55, 3, 3, glow)
  block(54, 55, 3, 3, glow)
  for (let i = 0; i < 9; i++) put(50 + (i % 3), 62 + i, lit('#cdb48b'))
  return { light, lit }
}

/** A window with real weather for the season and real light for the hour. */
export function Window({ label, light }: { label: string; light: Light }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const g = canvas.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const season = seasonOf(new Date())
    let scene = g.createImageData(W, H)
    let mood = paintScene(scene, hourFor(light), season)
    let painted = Date.now()
    let seen = true
    let timer = 0
    let t = 40

    const draw = () => {
      if (Date.now() - painted > 120000) {
        scene = g.createImageData(W, H)
        mood = paintScene(scene, hourFor(light), season)
        painted = Date.now()
      }
      g.putImageData(scene, 0, 0)
      const dot = (x: number, y: number, c: string, a = 1, s = 1) => {
        g.globalAlpha = a
        g.fillStyle = c
        g.fillRect(Math.floor(x), Math.floor(y), s, s)
      }
      for (let c = 0; c < 2; c++) {
        const x = ((t * (0.06 + c * 0.03) + c * 70) % (W + 40)) - 30
        const y = 10 + c * 9
        for (const [dx, dy, w] of [[0, 2, 24], [4, 1, 15], [8, 0, 8]]) {
          g.globalAlpha = 0.22 + mood.light * 0.4
          g.fillStyle = '#fbfaf3'
          g.fillRect(Math.floor(x + dx), y + dy, w, 1)
        }
      }
      for (let i = 0; i < 5; i++) {
        const up = (t * 0.12 + i * 4) % 20
        dot(55 + Math.sin(up * 0.5) * 1.4 + up * 0.2, 43 - up, '#f4f1ea', Math.max(0, 0.5 - up / 42))
      }
      const n = season === 'winter' ? 46 : season === 'summer' ? 12 : 16
      for (let i = 0; i < n; i++) {
        const [a, b, c] = [noise(i + 1), noise(i + 200), noise(i + 400)]
        if (season === 'summer') {
          if (mood.light > 0.4) continue
          // Fireflies
          const on = Math.sin(t * 0.09 + i * 2.1)
          if (on > 0) dot(a * W + Math.sin(t * 0.03 + i) * 6, 46 + b * 20 + Math.cos(t * 0.04 + i) * 3, '#f6e58a', on)
          continue
        }
        const speed = season === 'winter' ? 0.16 + c * 0.2 : 0.12 + c * 0.1
        const x = (a * W + t * (season === 'winter' ? 0.05 : 0.18) + Math.sin(t * 0.05 + i) * 3) % W
        const y = (b * H + t * speed) % H
        dot(x, y, season === 'winter' ? '#ffffff' : LAND[season].tree[i % 2 ? 2 : 1], season === 'winter' ? 0.55 + c * 0.4 : 0.9)
      }
      g.globalAlpha = 1
      t++
    }
    const start = () => {
      clearInterval(timer)
      if (!still && seen && document.visibilityState === 'visible') timer = window.setInterval(draw, 90)
    }
    const watch = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting
      start()
    })
    watch.observe(canvas)
    document.addEventListener('visibilitychange', start)
    draw()
    start()
    return () => {
      clearInterval(timer)
      watch.disconnect()
      document.removeEventListener('visibilitychange', start)
    }
  }, [light])
  return (
    <div className="window">
      <canvas ref={ref} width={W} height={H} role="img" aria-label={label} />
    </div>
  )
}
