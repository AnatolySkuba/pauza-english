// Builds one continuous audio track (WAV) from many clips + pauses, so that "listen only" mode keeps
// playing with the screen off (a single <audio> element with Media Session controls).
import type { ClipDesc } from '../../shared/audio.js'
import { clipBlob } from './player'

export type Segment =
  | { kind: 'clip'; clip: ClipDesc; itemId?: string; label?: string; sub?: string }
  | { kind: 'pause'; ms: number; itemId?: string }

export interface TimelineEntry {
  start: number
  end: number
  itemId?: string
  label?: string
  sub?: string
}

const RATE = 24000

export async function buildMix(segments: Segment[], onProgress?: (done: number, total: number) => void) {
  const ctx = new OfflineAudioContext(1, RATE, RATE)
  const decoded = new Map<string, Float32Array>()
  const clipsNeeded = [...new Map(segments.filter((s) => s.kind === 'clip').map((s) => [(s as any).clip.key, (s as any).clip as ClipDesc])).values()]
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < clipsNeeded.length) {
      const c = clipsNeeded[next++]
      try {
        const blob = await clipBlob(c.key)
        if (blob) {
          const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
          decoded.set(c.key, buf.getChannelData(0).slice())
        }
      } catch {
        /* missing or undecodable clip: skipped */
      }
      onProgress?.(++done, clipsNeeded.length)
    }
  }
  await Promise.all([worker(), worker(), worker()])

  // an item whose clips did not all decode is dropped as a whole (no half drills / silent gaps)
  const broken = new Set<string>()
  for (const s of segments) if (s.kind === 'clip' && s.itemId && !decoded.has(s.clip.key)) broken.add(s.itemId)
  segments = segments.filter((s) => !(s.itemId && broken.has(s.itemId)))

  // assemble
  const parts: Float32Array[] = []
  const timeline: TimelineEntry[] = []
  let total = 0
  let lastWasPause = true
  for (const s of segments) {
    if (s.kind === 'pause') {
      if (lastWasPause && total === 0) continue
      const n = Math.round((s.ms / 1000) * RATE)
      parts.push(new Float32Array(n))
      total += n
      lastWasPause = true
      continue
    }
    const pcm = decoded.get(s.clip.key)
    if (!pcm) continue
    timeline.push({ start: total / RATE, end: (total + pcm.length) / RATE, itemId: s.itemId, label: s.label, sub: s.sub })
    parts.push(pcm)
    total += pcm.length
    lastWasPause = false
  }
  return { blob: encodeWav(parts, total), duration: total / RATE, timeline, skipped: broken.size }
}

function encodeWav(parts: Float32Array[], total: number): Blob {
  const buffer = new ArrayBuffer(44 + total * 2)
  const v = new DataView(buffer)
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF')
  v.setUint32(4, 36 + total * 2, true)
  w(8, 'WAVE')
  w(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true)
  v.setUint32(28, RATE * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  w(36, 'data')
  v.setUint32(40, total * 2, true)
  let o = 44
  for (const p of parts)
    for (let i = 0; i < p.length; i++, o += 2) {
      const x = Math.max(-1, Math.min(1, p[i]))
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true)
    }
  return new Blob([buffer], { type: 'audio/wav' })
}
