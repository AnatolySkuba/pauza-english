<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import type { Dialogue, InterviewQ, Item, Phrase, Unit, Vocab } from '../types'
import { clips } from '../../shared/audio.js'
import { buildMix, type Segment, type TimelineEntry } from '../audio/mix'
import { stop as stopAudio } from '../audio/player'
import { items, orderedCourseUnits, packs, unitItems } from '../content'
import { holdSessionLock, logEvent, plan, saveMeta, srs, state } from '../db/store'
import { DAY } from '../engine/srs'

const router = useRouter()
type Program = 'mix' | 'phrases' | 'dialogues' | 'interview' | 'personal'
const PROGRAMS: { id: Program; title: string }[] = [
  { id: 'mix', title: '🔀 Мікс' },
  { id: 'phrases', title: '📖 Фрази юніту' },
  { id: 'dialogues', title: '💬 Діалоги' },
  { id: 'interview', title: '🎤 Співбесіда' },
]
const programs = computed(() => (packs.value.length ? [...PROGRAMS, { id: 'personal' as Program, title: '🔒 Мої історії' }] : PROGRAMS))
const program = ref<Program>('mix')
const minutes = ref(state.settings.hearMinutes)

const phase = ref<'pick' | 'building' | 'play'>('pick')
const buildProgress = ref({ done: 0, total: 0 })
const timeline = shallowRef<TimelineEntry[]>([])
const duration = ref(0)
const current = shallowRef<TimelineEntry | null>(null)
const playing = ref(false)
const pos = ref(0)
const err = ref('')

const audio = new Audio()
let url = ''
let disposed = false
let buildToken = 0

/** Per-run state: every start() is a separate listening session. */
interface Run {
  sid: string
  program: Program
  started: boolean
  finished: boolean
  listenedMs: number
  playingSince: number
  lastT: number
  logged: Set<string>
  release: () => void
  /** end time of each item's last segment: an item counts as listened when playback passes it */
  itemEnd: Map<string, number>
}
let run: Run | null = null
let cpTimer: ReturnType<typeof setInterval> | undefined

// ---------- building blocks ----------
const estSec = (text: string, uk = false) => text.length / (uk ? 12 : 14) + 0.4
function phraseDrill(p: Phrase): [Segment[], number] {
  const meta = { itemId: p.id, label: p.en, sub: p.uk }
  return [
    [
      { kind: 'clip', clip: clips.phraseUk(p), ...meta },
      { kind: 'pause', ms: 2600, itemId: p.id },
      { kind: 'clip', clip: clips.phraseEn(p), ...meta },
      { kind: 'pause', ms: 1200, itemId: p.id },
      { kind: 'clip', clip: clips.phraseEnAlt(p), ...meta },
      { kind: 'pause', ms: 1800, itemId: p.id },
    ],
    estSec(p.uk, true) + 2 * estSec(p.en) + 5.6,
  ]
}
function vocabDrill(v: Vocab): [Segment[], number] {
  const meta = { itemId: v.id, label: `${v.en} — ${v.example}`, sub: v.uk }
  return [
    [
      { kind: 'clip', clip: clips.vocabUk(v), ...meta },
      { kind: 'pause', ms: 2000, itemId: v.id },
      { kind: 'clip', clip: clips.vocabEn(v), ...meta },
      { kind: 'pause', ms: 800, itemId: v.id },
      { kind: 'clip', clip: clips.vocabExample(v), ...meta },
      { kind: 'pause', ms: 1600, itemId: v.id },
    ],
    estSec(v.uk, true) + estSec(v.en) + estSec(v.example) + 4.4,
  ]
}
function dialogueSegs(d: Dialogue): [Segment[], number] {
  const idx = Number(d.id.split('.')[1].replace('d', '')) - 1
  const segs: Segment[] = []
  let sec = 2
  for (const l of d.lines) {
    segs.push({ kind: 'clip', clip: clips.dialogueLine(idx, l), itemId: d.id, label: `${d.speakers[l.s]}: ${l.en}`, sub: l.uk }, { kind: 'pause', ms: 380, itemId: d.id })
    sec += estSec(l.en) + 0.4
  }
  segs.push({ kind: 'pause', ms: 2000 })
  return [segs, sec]
}
function interviewSegs(q: InterviewQ): [Segment[], number] {
  return [
    [
      { kind: 'clip', clip: clips.interviewQ(q), itemId: q.id, label: q.q, sub: 'Подумайте над відповіддю…' },
      { kind: 'pause', ms: 5000, itemId: q.id },
      { kind: 'clip', clip: clips.interviewAnswer(q), itemId: q.id, label: 'Зразок відповіді', sub: q.q },
      { kind: 'pause', ms: 2200, itemId: q.id },
    ],
    estSec(q.q) + estSec(q.answer) + 7.2,
  ]
}
function itemSegs(it: Item): [Segment[], number] | null {
  if (it.kind === 'phrase') return phraseDrill(it.phrase!)
  if (it.kind === 'vocab') return vocabDrill(it.vocab!)
  if (it.kind === 'dialogue') return dialogueSegs(it.dialogue!)
  if (it.kind === 'interview') return interviewSegs(it.interview!)
  return null
}

function currentUnit(): Unit | null {
  for (const u of orderedCourseUnits(plan.value)) {
    const list = unitItems.value.get(u.id) || []
    if (list.some((it) => !srs.has(it.id))) return u
  }
  return orderedCourseUnits(plan.value).slice(-1)[0] || null
}

function collect(): Segment[] {
  const budget = minutes.value * 60
  const out: Segment[] = []
  let used = 0
  const seen = new Set<string>()
  const add = (it: Item | undefined) => {
    if (!it || seen.has(it.id) || used >= budget) return
    const r = itemSegs(it)
    if (!r) return
    seen.add(it.id)
    out.push(...r[0])
    used += r[1]
  }
  const unit = currentUnit()
  const uItems = unit ? unitItems.value.get(unit.id) || [] : []
  const now = Date.now()
  const known = [...srs.values()].map((s) => ({ s, it: items.value.get(s.id) })).filter((x) => x.it)

  if (program.value === 'mix') {
    const due = known.filter((x) => x.s.due <= now && (x.it!.kind === 'phrase' || x.it!.kind === 'vocab')).sort((a, b) => a.s.due - b.s.due)
    const recent = known.filter((x) => now - x.s.intro < 3 * DAY && (x.it!.kind === 'phrase' || x.it!.kind === 'vocab')).sort((a, b) => b.s.intro - a.s.intro)
    const upcoming = uItems.filter((it) => !srs.has(it.id) && it.kind === 'phrase').slice(0, 6)
    const dlg = uItems.find((it) => it.kind === 'dialogue')
    const iv = [...uItems, ...packs.value.flatMap((p) => unitItems.value.get(p.id) || [])].filter((it) => it.kind === 'interview')
    const plan1 = [...due.slice(0, 12).map((x) => x.it!), ...recent.slice(0, 6).map((x) => x.it!), ...upcoming]
    plan1.splice(Math.min(6, plan1.length), 0, ...(dlg ? [dlg] : []))
    if (iv.length) plan1.splice(Math.min(12, plan1.length), 0, iv[Math.floor(Math.random() * iv.length)])
    plan1.forEach(add)
    // fill the rest with older known phrases
    known
      .filter((x) => x.it!.kind === 'phrase')
      .sort(() => Math.random() - 0.5)
      .forEach((x) => add(x.it))
    uItems.filter((it) => it.kind === 'phrase').forEach(add)
  } else if (program.value === 'phrases') {
    uItems.filter((it) => it.kind === 'phrase' || it.kind === 'vocab').forEach(add)
  } else if (program.value === 'dialogues') {
    const units = orderedCourseUnits(plan.value)
    const idx = unit ? units.findIndex((u) => u.id === unit.id) : 0
    for (let i = idx; i >= 0; i--) (unitItems.value.get(units[i].id) || []).filter((it) => it.kind === 'dialogue').forEach(add)
  } else if (program.value === 'interview') {
    const units = orderedCourseUnits(plan.value)
    const idx = unit ? units.findIndex((u) => u.id === unit.id) : 0
    const pool = [...packs.value.flatMap((p) => unitItems.value.get(p.id) || []), ...units.slice(0, idx + 1).flatMap((u) => unitItems.value.get(u.id) || [])].filter((it) => it.kind === 'interview')
    pool.sort(() => Math.random() - 0.5).forEach(add)
  } else {
    const list = packs.value.flatMap((p) => unitItems.value.get(p.id) || [])
    const introduced = list.filter((it) => srs.has(it.id))
    ;[...introduced, ...list].filter((it) => it.kind !== 'grammarIntro').forEach(add)
  }
  return out
}

// ---------- playback ----------
function listenedNow(r: Run) {
  return r.listenedMs + (r.playingSince ? Math.min(Date.now() - r.playingSince, 30 * 60_000) : 0)
}

function checkpointRun() {
  const r = run
  if (!r || !r.started || r.finished) return
  state.meta.openSession = { sid: r.sid, mode: 'hear', start: Date.now() - listenedNow(r), dur: Math.round(listenedNow(r)), n: r.logged.size, updated: Date.now() }
  saveMeta()
}

async function finishRun() {
  const r = run
  if (!r || r.finished || !r.started) return
  r.finished = true
  r.release()
  if (r.playingSince) {
    r.listenedMs = listenedNow(r)
    r.playingSince = 0
  }
  if (cpTimer) clearInterval(cpTimer)
  await logEvent({ t: Date.now(), type: 'session_end', sid: r.sid, mode: 'hear', dur: Math.round(r.listenedMs), n: r.logged.size, extra: { program: r.program } })
  if (state.meta.openSession?.sid === r.sid) {
    state.meta.openSession = undefined
    await saveMeta()
  }
}

async function start() {
  err.value = ''
  audio.pause()
  await finishRun()
  const my = ++buildToken
  phase.value = 'building'
  state.settings.hearMinutes = minutes.value
  const segs = collect()
  if (!segs.length) {
    err.value = 'Поки немає що слухати в цій програмі.'
    phase.value = 'pick'
    return
  }
  stopAudio()
  const mix = await buildMix(segs, (done, total) => (buildProgress.value = { done, total }))
  if (disposed || my !== buildToken) return
  if (!mix.timeline.length) {
    err.value = 'Аудіо недоступне офлайн. Під’єднайтеся до інтернету один раз, щоб завантажити його.'
    phase.value = 'pick'
    return
  }
  if (mix.skipped) err.value = `Пропущено елементів без аудіо: ${mix.skipped}`
  if (url) URL.revokeObjectURL(url)
  url = URL.createObjectURL(mix.blob)
  timeline.value = mix.timeline
  duration.value = mix.duration
  const itemEnd = new Map<string, number>()
  for (const e of mix.timeline) if (e.itemId) itemEnd.set(e.itemId, Math.max(itemEnd.get(e.itemId) || 0, e.end))
  run = { sid: Math.random().toString(36).slice(2, 10), program: program.value, started: false, finished: false, listenedMs: 0, playingSince: 0, lastT: 0, logged: new Set(), itemEnd, release: () => {} }
  current.value = null
  pos.value = 0
  audio.src = url
  phase.value = 'play'
  setupMediaSession()
  await play()
}

async function play() {
  try {
    await audio.play()
  } catch (e) {
    err.value = String(e)
  }
}
function toggle() {
  audio.paused ? play() : audio.pause()
}
function seek(delta: number) {
  audio.currentTime = Math.max(0, Math.min(duration.value, audio.currentTime + delta))
}
function jumpItem(dir: 1 | -1) {
  const t = audio.currentTime
  const tl = timeline.value
  const curIdx = tl.findIndex((e) => e.start <= t && t < e.end + 3)
  const curItem = tl[curIdx]?.itemId
  if (dir === 1) {
    const next = tl.find((e) => e.start > t && e.itemId !== curItem)
    if (next) audio.currentTime = next.start
  } else {
    const first = tl.find((e) => e.itemId === curItem)
    if (first && t - first.start > 2) audio.currentTime = first.start
    else {
      const prev = [...tl].reverse().find((e) => e.end < (first?.start ?? t) && e.itemId !== curItem)
      const prevFirst = prev && tl.find((e) => e.itemId === prev.itemId)
      if (prevFirst) audio.currentTime = prevFirst.start
    }
  }
}

const MS_ACTIONS: MediaSessionAction[] = ['play', 'pause', 'seekbackward', 'seekforward', 'nexttrack', 'previoustrack']
function setupMediaSession() {
  if (!('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  const handlers: Partial<Record<MediaSessionAction, () => void>> = {
    play: () => play(),
    pause: () => audio.pause(),
    seekbackward: () => seek(-10),
    seekforward: () => seek(10),
    nexttrack: () => jumpItem(1),
    previoustrack: () => jumpItem(-1),
  }
  for (const a of MS_ACTIONS) {
    try {
      ms.setActionHandler(a, handlers[a] || null)
    } catch {
      /* unsupported action */
    }
  }
}
function clearMediaSession() {
  if (!('mediaSession' in navigator)) return
  for (const a of MS_ACTIONS) {
    try {
      navigator.mediaSession.setActionHandler(a, null)
    } catch {
      /* ignore */
    }
  }
  navigator.mediaSession.metadata = null
}

function updateMeta(e: TimelineEntry | null) {
  if (!('mediaSession' in navigator) || !e) return
  navigator.mediaSession.metadata = new MediaMetadata({
    title: e.label || 'Pauza',
    artist: state.settings.showTranslationInHear ? e.sub || '' : 'Pauza',
    album: 'Pauza · English',
    artwork: [{ src: `${import.meta.env.BASE_URL}icons/icon-512.png`, sizes: '512x512', type: 'image/png' }],
  })
}

audio.addEventListener('play', () => {
  playing.value = true
  const r = run
  if (!r) return
  r.lastT = audio.currentTime
  r.playingSince = Date.now()
  if (!r.started) {
    r.started = true
    r.release = holdSessionLock(r.sid)
    logEvent({ t: Date.now(), type: 'session_start', sid: r.sid, mode: 'hear', extra: { program: r.program, minutes: minutes.value } })
    cpTimer = setInterval(checkpointRun, 15_000)
  }
})
audio.addEventListener('pause', () => {
  playing.value = false
  const r = run
  if (r?.playingSince) {
    r.listenedMs = listenedNow(r)
    r.playingSince = 0
  }
  checkpointRun()
})
audio.addEventListener('seeking', () => {
  if (run) run.lastT = -1 // a jump is not "listening through"
})
audio.addEventListener('ended', () => {
  playing.value = false
  const r = run
  if (r) for (const [id] of r.itemEnd) if (!r.logged.has(id) && (r.itemEnd.get(id) || 0) >= duration.value - 0.5 && r.lastT >= 0) markListened(r, id)
  finishRun()
})
function markListened(r: Run, id: string) {
  r.logged.add(id)
  logEvent({ t: Date.now(), type: 'listen', sid: r.sid, mode: 'hear', item: id, ex: 'listen' })
}
audio.addEventListener('timeupdate', () => {
  const t = audio.currentTime
  const r = run
  pos.value = t
  if (r) {
    // continuous playback crossed the end of an item's last segment → listened
    if (r.lastT >= 0 && t > r.lastT && t - r.lastT < 5) for (const [id, end] of r.itemEnd) if (!r.logged.has(id) && r.lastT < end && end <= t) markListened(r, id)
    r.lastT = t
  }
  const tl = timeline.value
  const e = tl.find((x) => x.start <= t && t < x.end) || null
  if (e && e !== current.value) {
    current.value = e
    updateMeta(e)
  }
})

function close() {
  audio.pause()
  finishRun().then(() => router.push('/'))
}

const onPageHide = (e: PageTransitionEvent) => (e.persisted ? checkpointRun() : finishRun())
window.addEventListener('pagehide', onPageHide)
onBeforeUnmount(() => {
  disposed = true
  buildToken++
  window.removeEventListener('pagehide', onPageHide)
  audio.pause()
  finishRun()
  audio.removeAttribute('src')
  audio.load()
  if (url) URL.revokeObjectURL(url)
  clearMediaSession()
  if (cpTimer) clearInterval(cpTimer)
})

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
</script>

<template>
  <div class="screen">
    <div class="row">
      <button class="icon-btn" aria-label="Закрити" @click="close">✕</button>
      <h1>🎧 Тільки слухаю</h1>
    </div>

    <template v-if="phase === 'pick'">
      <div class="card">
        <h2>Що слухаємо?</h2>
        <div class="tiles">
          <button v-for="p in programs" :key="p.id" class="tile" :style="program === p.id ? 'border-color: var(--accent)' : ''" @click="program = p.id">{{ p.title }}</button>
        </div>
        <h3>Тривалість</h3>
        <div class="tiles">
          <button v-for="m in [3, 5, 10, 15]" :key="m" class="tile" :style="minutes === m ? 'border-color: var(--accent)' : ''" @click="minutes = m">{{ m }} хв</button>
        </div>
        <p class="muted small" style="margin-top: 12px">
          Формат фраз: українська → пауза (скажіть подумки) → англійська ×2. Можна вимкнути екран — керування з навушників або шторки.
        </p>
      </div>
      <p v-if="err" class="note">{{ err }}</p>
      <div class="bottom">
        <button class="btn primary block" @click="start">▶ Почати</button>
      </div>
    </template>

    <template v-else-if="phase === 'building'">
      <div class="card center">
        <p>Готую аудіо… {{ buildProgress.done }}/{{ buildProgress.total }}</p>
        <div class="progress"><div :style="{ width: (buildProgress.done / Math.max(1, buildProgress.total)) * 100 + '%' }" /></div>
      </div>
    </template>

    <template v-else>
      <div class="card" style="min-height: 160px">
        <p class="bigtext" style="font-size: 1.25rem">{{ current?.label || '…' }}</p>
        <p v-if="state.settings.showTranslationInHear" class="uk">{{ current?.sub }}</p>
      </div>
      <div class="progress"><div :style="{ width: (pos / Math.max(1, duration)) * 100 + '%' }" /></div>
      <div class="row small muted"><span>{{ mmss(pos) }}</span><span class="spacer" /><span>{{ mmss(duration) }}</span></div>
      <div class="row" style="justify-content: center; gap: 18px">
        <button class="btn" aria-label="Попередня" @click="jumpItem(-1)">⏮</button>
        <button class="btn" aria-label="Назад 10 с" @click="seek(-10)">↺10</button>
        <button class="mic" :aria-label="playing ? 'Пауза' : 'Грати'" @click="toggle">{{ playing ? '⏸' : '▶' }}</button>
        <button class="btn" aria-label="Вперед 10 с" @click="seek(10)">10↻</button>
        <button class="btn" aria-label="Наступна" @click="jumpItem(1)">⏭</button>
      </div>
      <p v-if="err" class="note small">{{ err }}</p>
      <div class="bottom">
        <button class="btn block" @click="audio.pause(); finishRun(); phase = 'pick'">Інша програма</button>
      </div>
    </template>
  </div>
</template>
