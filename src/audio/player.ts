import { reactive } from 'vue'
import type { ClipDesc } from '../../shared/audio.js'
import { VOICES, unitClips } from '../../shared/audio.js'
import * as db from '../db/idb'
import type { Unit } from '../types'

const BASE = import.meta.env.BASE_URL

export const audioState = reactive({
  /** keys of generated clips deployed with the app */
  available: new Set<string>() as Set<string>,
  /** keys of clips stored on the device (personal packs) */
  local: new Set<string>() as Set<string>,
  playing: '' as string,
  prefetch: { done: 0, total: 0, unit: '', failed: 0 },
})

export async function initAudio() {
  // the clip index is persisted, so a cold offline start still knows which clips exist (cached bytes)
  let keys: string[] | undefined
  try {
    const res = await fetch(`${BASE}audio/index.json`, { cache: 'no-cache' })
    if (res.ok) {
      keys = (await res.json()) as string[]
      await db.kvSet('audioIndex', keys)
    }
  } catch {
    /* offline */
  }
  if (!keys) keys = (await db.kvGet<string[]>('audioIndex').catch(() => undefined)) || []
  audioState.available = new Set(keys)
  try {
    audioState.local = new Set((await db.getAllKeys('audio')).map(String))
  } catch {
    /* ignore */
  }
}

export function hasClip(key: string) {
  return audioState.available.has(key) || audioState.local.has(key)
}

/** Raw audio bytes of a clip (from the device store or the network/SW cache). */
export async function clipBlob(key: string): Promise<Blob | null> {
  if (audioState.local.has(key)) return (await db.get<Blob>('audio', key)) || null
  if (!audioState.available.has(key)) return null
  const res = await fetch(`${BASE}audio/${key}.m4a`)
  return res.ok ? await res.blob() : null
}

const urlCache = new Map<string, string>()
async function clipUrl(key: string): Promise<string | null> {
  const hit = urlCache.get(key)
  if (hit) return hit
  const blob = await clipBlob(key)
  if (!blob) return null
  const url = URL.createObjectURL(blob)
  urlCache.set(key, url)
  if (urlCache.size > 150) {
    const [k, u] = urlCache.entries().next().value as [string, string]
    URL.revokeObjectURL(u)
    urlCache.delete(k)
  }
  return url
}

let el: HTMLAudioElement | null = null
let token = 0
let seq = 0
/** resolves the promise of the clip that is currently playing (so cancelled playback never hangs) */
let settle: (() => void) | null = null

function halt() {
  token++
  if (el) {
    el.pause()
    el.onended = null
    el.onerror = null
  }
  settle?.()
  settle = null
  if ('speechSynthesis' in window) speechSynthesis.cancel()
  audioState.playing = ''
}

/** Stop any playback, including a running playAll sequence. */
export function stop() {
  seq++
  halt()
}

function speak(text: string, lang: string, rate: number): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = lang
    u.rate = rate
    const v = speechSynthesis.getVoices().find((x) => x.lang.replace('_', '-').startsWith(lang))
    if (v) u.voice = v
    u.onend = () => resolve()
    u.onerror = () => resolve()
    speechSynthesis.speak(u)
  })
}

/** Play one clip; resolves when finished (or immediately when stopped). */
export async function play(clip: ClipDesc, opts: { rate?: number } = {}): Promise<void> {
  halt()
  const my = ++token
  const rate = opts.rate ?? 1
  audioState.playing = clip.key
  const url = hasClip(clip.key) ? await clipUrl(clip.key).catch(() => null) : null
  if (my !== token) return
  if (!url) {
    await speak(clip.text, VOICES[clip.voice]?.lang || 'en-US', rate)
    if (my === token) audioState.playing = ''
    return
  }
  el = el || new Audio()
  el.src = url
  el.playbackRate = rate
  el.preservesPitch = true
  await new Promise<void>((resolve) => {
    if (!el) return resolve()
    settle = resolve
    el.onended = () => resolve()
    el.onerror = () => resolve()
    el.play().catch(() => resolve())
  })
  if (my === token) settle = null
  if (my === token) audioState.playing = ''
}

/** Play clips one after another; `onIndex` reports the clip being played. Stopped by stop(). */
export async function playAll(list: ClipDesc[], gapMs = 350, opts: { rate?: number; onIndex?: (i: number) => void } = {}) {
  const my = ++seq
  for (let i = 0; i < list.length; i++) {
    if (my !== seq) return
    opts.onIndex?.(i)
    await play(list[i], opts)
    if (my !== seq) return
    await new Promise((r) => setTimeout(r, gapMs))
  }
  opts.onIndex?.(-1)
}

/**
 * Download a unit's clips for offline use. Writes into the same Cache Storage bucket the service
 * worker serves audio from ('pauza-audio'), so it works even before the SW controls the page.
 */
export async function prefetchUnit(unit: Unit) {
  if (!navigator.onLine || !('caches' in window)) return
  const keys = unitClips(unit)
    .map((c) => c.key)
    .filter((k) => audioState.available.has(k))
  const cache = await caches.open('pauza-audio').catch(() => null)
  if (!cache) return
  audioState.prefetch = { done: 0, total: keys.length, unit: unit.id, failed: 0 }
  let i = 0
  const worker = async () => {
    while (i < keys.length) {
      const url = new URL(`${BASE}audio/${keys[i++]}.m4a`, location.href).href
      try {
        if (!(await cache.match(url))) {
          const res = await fetch(url, { cache: 'no-store' })
          if (!res.ok) throw new Error(String(res.status))
          await cache.put(url, res)
        }
        audioState.prefetch.done++
      } catch {
        audioState.prefetch.failed++
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
}
