<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import type { Dialogue, InterviewQ, Item, Phrase, Unit, Vocab } from '../types'
import { clips } from '../../shared/audio.js'
import { buildMix, type Segment, type TimelineEntry } from '../audio/mix'
import { stop as stopAudio } from '../audio/player'
import { items, orderedCourseUnits, packs, unitItems } from '../content'
import { logEvent, plan, srs, state } from '../db/store'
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
const current = ref<TimelineEntry | null>(null)
const playing = ref(false)
const pos = ref(0)
const err = ref('')

const audio = new Audio()
let url = ''
const sid = Math.random().toString(36).slice(2, 10)
let started = false
let listenedMs = 0
let lastT = 0
const logged = new Set<string>()

// ---------- building blocks ----------
const estSec = (text: string, uk = false) => text.length / (uk ? 12 : 14) + 0.4
function phraseDrill(p: Phrase): [Segment[], number] {
  const meta = { itemId: p.id, label: p.en, sub: p.uk }
  return [
    [
      { kind: 'clip', clip: clips.phraseUk(p), ...meta },
      { kind: 'pause', ms: 2600 },
      { kind: 'clip', clip: clips.phraseEn(p), ...meta },
      { kind: 'pause', ms: 1200 },
      { kind: 'clip', clip: clips.phraseEnAlt(p), ...meta },
      { kind: 'pause', ms: 1800 },
    ],
    estSec(p.uk, true) + 2 * estSec(p.en) + 5.6,
  ]
}
function vocabDrill(v: Vocab): [Segment[], number] {
  const meta = { itemId: v.id, label: `${v.en} — ${v.example}`, sub: v.uk }
  return [
    [
      { kind: 'clip', clip: clips.vocabUk(v), ...meta },
      { kind: 'pause', ms: 2000 },
      { kind: 'clip', clip: clips.vocabEn(v), ...meta },
      { kind: 'pause', ms: 800 },
      { kind: 'clip', clip: clips.vocabExample(v), ...meta },
      { kind: 'pause', ms: 1600 },
    ],
    estSec(v.uk, true) + estSec(v.en) + estSec(v.example) + 4.4,
  ]
}
function dialogueSegs(d: Dialogue): [Segment[], number] {
  const idx = Number(d.id.split('.')[1].replace('d', '')) - 1
  const segs: Segment[] = []
  let sec = 2
  for (const l of d.lines) {
    segs.push({ kind: 'clip', clip: clips.dialogueLine(idx, l), itemId: d.id, label: `${d.speakers[l.s]}: ${l.en}`, sub: l.uk }, { kind: 'pause', ms: 380 })
    sec += estSec(l.en) + 0.4
  }
  segs.push({ kind: 'pause', ms: 2000 })
  return [segs, sec]
}
function interviewSegs(q: InterviewQ): [Segment[], number] {
  return [
    [
      { kind: 'clip', clip: clips.interviewQ(q), itemId: q.id, label: q.q, sub: 'Подумайте над відповіддю…' },
      { kind: 'pause', ms: 5000 },
      { kind: 'clip', clip: clips.interviewAnswer(q), itemId: q.id, label: 'Зразок відповіді', sub: q.q },
      { kind: 'pause', ms: 2200 },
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
async function start() {
  err.value = ''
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
  if (!mix.timeline.length) {
    err.value = 'Аудіо недоступне офлайн. Під’єднайтеся до інтернету один раз, щоб завантажити його.'
    phase.value = 'pick'
    return
  }
  if (url) URL.revokeObjectURL(url)
  url = URL.createObjectURL(mix.blob)
  timeline.value = mix.timeline
  duration.value = mix.duration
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

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  ms.setActionHandler('play', () => play())
  ms.setActionHandler('pause', () => audio.pause())
  ms.setActionHandler('seekbackward', () => seek(-10))
  ms.setActionHandler('seekforward', () => seek(10))
  ms.setActionHandler('nexttrack', () => jumpItem(1))
  ms.setActionHandler('previoustrack', () => jumpItem(-1))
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
  lastT = audio.currentTime
  if (!started) {
    started = true
    logEvent({ t: Date.now(), type: 'session_start', sid, mode: 'hear', extra: { program: program.value, minutes: minutes.value } })
  }
})
audio.addEventListener('pause', () => (playing.value = false))
audio.addEventListener('ended', () => {
  playing.value = false
  finishSession()
})
audio.addEventListener('timeupdate', () => {
  const t = audio.currentTime
  const d = t - lastT
  if (d > 0 && d < 3) listenedMs += d * 1000
  lastT = t
  pos.value = t
  const tl = timeline.value
  const e = tl.find((x) => x.start <= t && t < x.end) || null
  if (e && e !== current.value) {
    // log the previous item as listened once we move past it
    const prev = current.value
    if (prev?.itemId && prev.itemId !== e.itemId && !logged.has(prev.itemId)) {
      logged.add(prev.itemId)
      logEvent({ t: Date.now(), type: 'listen', sid, mode: 'hear', item: prev.itemId, ex: 'listen' })
    }
    current.value = e
    updateMeta(e)
  }
})

let finished = false
async function finishSession() {
  if (finished || !started) return
  finished = true
  const last = current.value
  if (last?.itemId && !logged.has(last.itemId) && audio.ended) {
    logged.add(last.itemId)
    await logEvent({ t: Date.now(), type: 'listen', sid, mode: 'hear', item: last.itemId, ex: 'listen' })
  }
  await logEvent({ t: Date.now(), type: 'session_end', sid, mode: 'hear', dur: Math.round(listenedMs), n: logged.size, extra: { program: program.value } })
}

function close() {
  audio.pause()
  finishSession().then(() => router.push('/'))
}

onBeforeUnmount(() => {
  audio.pause()
  finishSession()
  if (url) URL.revokeObjectURL(url)
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null
})
window.addEventListener('pagehide', () => finishSession())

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
        <button class="btn block" @click="audio.pause(); phase = 'pick'">Інша програма</button>
      </div>
    </template>
  </div>
</template>
