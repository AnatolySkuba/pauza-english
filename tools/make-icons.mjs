#!/usr/bin/env node
// Generates PWA icons (PNG) with a tiny anti-aliased rasterizer — no image tools needed.
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../public/icons')
mkdirSync(OUT, { recursive: true })

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

// shapes in unit coordinates (0..1); each returns true if point inside
const roundRect = (x, y, w, h, r) => (px, py) => {
  const cx = Math.max(x + r, Math.min(px, x + w - r))
  const cy = Math.max(y + r, Math.min(py, y + h - r))
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r && px >= x && px <= x + w && py >= y && py <= y + h
}
const circle = (cx, cy, r) => (px, py) => (px - cx) ** 2 + (py - cy) ** 2 <= r * r
const ellipse = (cx, cy, rx, ry) => (px, py) => ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1
const tri = (ax, ay, bx, by, cx, cy) => (px, py) => {
  const s = (x1, y1, x2, y2) => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2)
  const d1 = s(ax, ay, bx, by), d2 = s(bx, by, cx, cy), d3 = s(cx, cy, ax, ay)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}
const ring = (cx, cy, r1, r2, onlyTop = false) => (px, py) => {
  const d = (px - cx) ** 2 + (py - cy) ** 2
  return d <= r2 * r2 && d >= r1 * r1 && (!onlyTop || py <= cy)
}
const not = (f) => (x, y) => !f(x, y)
const and = (...fs) => (x, y) => fs.every((f) => f(x, y))

function render(size, layers) {
  const SS = 4
  const px = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const ux = (x + (sx + 0.5) / SS) / size
          const uy = (y + (sy + 0.5) / SS) / size
          let col = null
          for (const [shape, color] of layers) if (shape(ux, uy)) col = color
          if (col) {
            r += col[0]; g += col[1]; b += col[2]; a += 255
          }
        }
      const n = SS * SS
      const i = (y * size + x) * 4
      const alpha = a / n
      px[i] = alpha ? (r / n) * (255 / alpha) : 0
      px[i + 1] = alpha ? (g / n) * (255 / alpha) : 0
      px[i + 2] = alpha ? (b / n) * (255 / alpha) : 0
      px[i + 3] = alpha
    }
  return png(size, px)
}

function crc32(buf) {
  let c, crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const BG = hex('#0b1220'), ACC = hex('#38bdf8'), INK = hex('#0b1220'), WHITE = hex('#ffffff')

// main logo: speech bubble with a "pause" sign, scaled by k around the center
function logo(k = 1, withBg = true, fullBleed = false) {
  const s = (v) => 0.5 + (v - 0.5) * k
  const L = []
  if (withBg) L.push([fullBleed ? () => true : roundRect(0, 0, 1, 1, 0.22), BG])
  L.push([roundRect(s(0.18), s(0.2), 0.64 * k, 0.5 * k, 0.14 * k), ACC])
  L.push([tri(s(0.3), s(0.66), s(0.46), s(0.66), s(0.28), s(0.84)), ACC])
  L.push([roundRect(s(0.38), s(0.31), 0.085 * k, 0.28 * k, 0.03 * k), INK])
  L.push([roundRect(s(0.535), s(0.31), 0.085 * k, 0.28 * k, 0.03 * k), INK])
  return L
}

writeFileSync(join(OUT, 'icon-192.png'), render(192, logo()))
writeFileSync(join(OUT, 'icon-512.png'), render(512, logo()))
writeFileSync(join(OUT, 'maskable-512.png'), render(512, logo(0.72, true, true)))

// shortcut icons: coloured circle + simple glyph
const glyphs = {
  speak: [[roundRect(0.27, 0.3, 0.46, 0.32, 0.1), WHITE], [tri(0.34, 0.58, 0.46, 0.58, 0.32, 0.72), WHITE], [circle(0.38, 0.46, 0.035), hex('#7c5cf0')], [circle(0.5, 0.46, 0.035), hex('#7c5cf0')], [circle(0.62, 0.46, 0.035), hex('#7c5cf0')]],
  seehear: [[ellipse(0.5, 0.5, 0.25, 0.15), WHITE], [circle(0.5, 0.5, 0.08), hex('#0ea5e9')], [ring(0.5, 0.5, 0.29, 0.33, true), WHITE]],
  see: [[ellipse(0.5, 0.5, 0.26, 0.16), WHITE], [circle(0.5, 0.5, 0.085), hex('#10b981')], [circle(0.5, 0.5, 0.035), WHITE]],
  hear: [[and(ring(0.5, 0.52, 0.17, 0.22), (x, y) => y <= 0.55), WHITE], [roundRect(0.26, 0.5, 0.1, 0.18, 0.04), WHITE], [roundRect(0.64, 0.5, 0.1, 0.18, 0.04), WHITE]],
}
const colors = { speak: '#a78bfa', seehear: '#38bdf8', see: '#34d399', hear: '#f5a524' }
for (const [m, g] of Object.entries(glyphs)) writeFileSync(join(OUT, `sc-${m}.png`), render(192, [[circle(0.5, 0.5, 0.48), hex(colors[m])], ...g]))

writeFileSync(
  join(OUT, '../favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#0b1220"/><rect x="18" y="20" width="64" height="50" rx="14" fill="#38bdf8"/><path d="M30 66h16L28 84z" fill="#38bdf8"/><rect x="38" y="31" width="8.5" height="28" rx="3" fill="#0b1220"/><rect x="53.5" y="31" width="8.5" height="28" rx="3" fill="#0b1220"/></svg>\n`,
)
console.log('icons written to', OUT)
void not
