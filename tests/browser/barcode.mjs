// Draws an EAN-13 barcode as a picture and as a short film for a pretend camera.
import { crc32, deflateSync } from 'node:zlib'

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const R = L.map((c) => c.replace(/./g, (b) => (b === '0' ? '1' : '0')))
const G = R.map((c) => [...c].reverse().join(''))
const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

function bars(code) {
  const d = [...code].map(Number)
  const left = d.slice(1, 7).map((n, i) => (FIRST[d[0]][i] === 'L' ? L : G)[n]).join('')
  return `101${left}01010${d.slice(7).map((n) => R[n]).join('')}101`
}

/** Shades of grey, w by h, a little tilted and speckled like a real photo. */
export function drawBarcode(code, w = 640, h = 480) {
  const pattern = bars(code)
  const px = Buffer.alloc(w * h)
  const unit = Math.floor((w * 0.62) / 95)
  const x0 = (w - unit * 95) / 2
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const along = x - x0 + (y - h / 2) * 0.05
      const card = x > w * 0.08 && x < w * 0.92 && y > h * 0.18 && y < h * 0.82
      const bar = y > h * 0.28 && y < h * 0.7 && along >= 0 && pattern[Math.floor(along / unit)] === '1'
      px[y * w + x] = (bar ? 38 : card ? 226 : 120) + ((x * 7919 + y * 104729) % 17) - 8
    }
  return { px, w, h }
}

export function toPng({ px, w, h }) {
  const raw = Buffer.alloc((w + 1) * h)
  for (let y = 0; y < h; y++) px.copy(raw, y * (w + 1) + 1, y * w, (y + 1) * w)
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head[8] = 8
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Two frames are plenty: the pretend camera plays them round and round. */
export function toFilm({ px, w, h }) {
  const grey = Buffer.alloc((w * h) / 2, 128)
  const frame = Buffer.concat([Buffer.from('FRAME\n'), px, grey])
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F10:1 Ip A1:1 C420jpeg\n`), frame, frame])
}
