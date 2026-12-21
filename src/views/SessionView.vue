<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { ExResult, Mode } from '../types'
import { SessionPlanner, type Step } from '../engine/session'
import { addBonusNew, grade, introduce, logEvent, newLimit, newToday, saveMeta, srs, state } from '../db/store'
import { stop as stopAudio } from '../audio/player'
import { MODES } from '../modes'
import IntroCard from '../components/ex/IntroCard.vue'
import ChoiceEx from '../components/ex/ChoiceEx.vue'
import TilesEx from '../components/ex/TilesEx.vue'
import SpeakEx from '../components/ex/SpeakEx.vue'
import GrammarIntro from '../components/ex/GrammarIntro.vue'
import DialogueEx from '../components/ex/DialogueEx.vue'
import InterviewEx from '../components/ex/InterviewEx.vue'

const route = useRoute()
const router = useRouter()
const initial = String(route.params.mode) as Mode
if (initial === 'hear') router.replace('/listen')
const mode = ref<Mode>(['speak', 'seehear', 'see'].includes(initial) ? initial : 'see')
const focusIds = String(route.query.focus || '')
  .split(',')
  .filter(Boolean)

const sid = Math.random().toString(36).slice(2, 10)
const planner = new SessionPlanner(mode.value, focusIds)
const step = shallowRef<Step | null>(null)
const stepNo = ref(0)
const phase = ref<'run' | 'summary' | 'empty'>('run')
const targetMs = ref(state.settings.sessionMinutes * 60_000)
const activeMs = ref(0)
const counts = ref({ n: 0, score: 0, graded: 0, intro: 0 })
let lastTick = Date.now()
let visible = true
let ended = false
let timer: ReturnType<typeof setInterval>

const remaining = computed(() => Math.max(0, targetMs.value - activeMs.value))
const pct = computed(() => Math.min(100, (activeMs.value / targetMs.value) * 100))

const component = computed(() => {
  switch (step.value?.ex) {
    case 'intro':
      return IntroCard
    case 'recognize':
    case 'reverse':
    case 'listen_choice':
    case 'cloze':
    case 'grammar_choice':
      return ChoiceEx
    case 'recall_tiles':
    case 'listen_tiles':
    case 'grammar_order':
      return TilesEx
    case 'shadow':
    case 'speak_translate':
      return SpeakEx
    case 'grammar_intro':
      return GrammarIntro
    case 'dialogue':
      return DialogueEx
    case 'interview_read':
    case 'interview_speak':
      return InterviewEx
    default:
      return null
  }
})

function tick() {
  const now = Date.now()
  if (visible && phase.value === 'run') activeMs.value += Math.min(now - lastTick, 5000)
  lastTick = now
}

function checkpoint() {
  state.meta.openSession = { sid, mode: mode.value, start: startTs, dur: activeMs.value, n: counts.value.n }
  saveMeta()
}

function onVisibility() {
  tick()
  visible = document.visibilityState === 'visible'
  lastTick = Date.now()
  if (!visible) checkpoint()
}

const startTs = Date.now()

function nextStep() {
  const s = planner.next(remaining.value)
  stepNo.value++
  step.value = s
  if (!s) phase.value = counts.value.n ? 'summary' : 'empty'
}

async function onDone(r: ExResult) {
  const s = step.value
  if (!s) return
  tick()
  const item = s.item
  if (s.ex === 'intro' || s.ex === 'grammar_intro') {
    await introduce(item, mode.value, sid, s.ex)
    counts.value.intro++
  } else if (!r.skipped && r.grade !== undefined) {
    if (!srs.has(item.id)) {
      await introduce(item, mode.value, sid, s.ex)
      counts.value.intro++
    }
    await grade(item, r.grade, mode.value, sid, s.ex, {
      ms: r.ms,
      score: r.score,
      heard: r.heard,
      extra: { ...(r.extra || {}), ...(s.practice ? { practice: true } : {}) },
    })
    counts.value.graded++
    counts.value.score += r.grade >= 2 ? 1 : r.grade === 1 ? 0.5 : 0
  }
  counts.value.n++
  planner.done(s)
  if (r.switchMode && r.switchMode !== mode.value) {
    mode.value = r.switchMode
    planner.mode = r.switchMode
    router.replace({ path: `/session/${r.switchMode}`, query: route.query })
  }
  checkpoint()
  if (remaining.value <= 0) {
    stopAudio()
    phase.value = 'summary'
    step.value = null
  } else nextStep()
}

async function moreNew() {
  await addBonusNew(5)
  more()
}

function more() {
  targetMs.value = activeMs.value + state.settings.sessionMinutes * 60_000
  phase.value = 'run'
  nextStep()
}

async function endSession() {
  if (ended) return
  ended = true
  tick()
  clearInterval(timer)
  stopAudio()
  if (counts.value.n > 0 || activeMs.value > 10_000) {
    await logEvent({ t: Date.now(), type: 'session_end', sid, mode: mode.value, dur: activeMs.value, n: counts.value.n, extra: { graded: counts.value.graded, intro: counts.value.intro } })
  }
  state.meta.openSession = undefined
  await saveMeta()
}

function close() {
  endSession().then(() => router.push('/'))
}

onMounted(async () => {
  await logEvent({ t: startTs, type: 'session_start', sid, mode: mode.value, extra: focusIds.length ? { focus: focusIds.length } : undefined })
  timer = setInterval(tick, 1000)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', endSession)
  nextStep()
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('pagehide', endSession)
  endSession()
})

const mm = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`
</script>

<template>
  <div class="screen">
    <div class="row">
      <button class="icon-btn" aria-label="Закрити" @click="close">✕</button>
      <div class="spacer">
        <div class="progress"><div :style="{ width: pct + '%' }" /></div>
      </div>
      <span class="small muted">{{ MODES[mode].icon }} {{ mm(remaining) }}</span>
    </div>
    <div v-if="step?.practice" class="small muted">Додаткова практика — нових фраз на сьогодні досить 👍</div>

    <template v-if="phase === 'run' && step && component">
      <component :is="component" :key="stepNo" :step="step" :mode="mode" @done="onDone" />
    </template>

    <template v-else-if="phase === 'summary'">
      <div class="card center">
        <div style="font-size: 2.4rem">🎉</div>
        <h1>Готово!</h1>
        <p class="muted">{{ mm(activeMs) }} · вправ: {{ counts.n }} · нових: {{ counts.intro }}</p>
        <p v-if="counts.graded">Точність: <b>{{ Math.round((counts.score / counts.graded) * 100) }}%</b></p>
      </div>
      <div class="bottom">
        <button class="btn primary block" @click="more">Ще {{ state.settings.sessionMinutes }} хв</button>
        <button v-if="newToday() >= newLimit()" class="btn block" @click="moreNew">+5 нових фраз на сьогодні</button>
        <button class="btn block" @click="close">На головну</button>
      </div>
    </template>

    <template v-else-if="phase === 'empty'">
      <div class="card center">
        <p>Немає вправ для цього режиму. Перевірте, чи завантажені уроки.</p>
      </div>
      <div class="bottom"><button class="btn block" @click="close">На головну</button></div>
    </template>
  </div>
</template>
