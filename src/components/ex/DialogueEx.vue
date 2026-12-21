<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { Step } from '../../engine/session'
import type { ExResult, Mode } from '../../types'
import { clips } from '../../../shared/audio.js'
import { playAll, stop } from '../../audio/player'
import { state } from '../../db/store'

const props = defineProps<{ step: Step; mode: Mode }>()
const emit = defineEmits<{ done: [ExResult] }>()

const t0 = Date.now()
const d = props.step.item.dialogue!
const unitDialogues = computed(() => d.id.split('.')[1])
const dIndex = Number(unitDialogues.value.replace('d', '')) - 1
const sound = props.mode !== 'see'
const lineClips = d.lines.map((l) => clips.dialogueLine(dIndex, l))

const phase = ref<'read' | 'quiz' | 'done'>('read')
const showText = ref(!sound)
const openUk = ref<Set<number>>(new Set())
const active = ref(-1)
const playing = ref(false)
const qi = ref(0)
const picked = ref<number | null>(null)
const correctCount = ref(0)

async function playDialogue() {
  if (playing.value) {
    stop()
    playing.value = false
    active.value = -1
    return
  }
  playing.value = true
  await playAll(lineClips, 250, { rate: state.settings.slowAudio ? 0.85 : 1, onIndex: (i) => (active.value = i) })
  playing.value = false
  active.value = -1
}

function toggleUk(i: number) {
  const s = new Set(openUk.value)
  s.has(i) ? s.delete(i) : s.add(i)
  openUk.value = s
}

const q = computed(() => d.questions[qi.value])
function pick(i: number) {
  if (picked.value !== null) return
  picked.value = i
  if (i === q.value.answer) correctCount.value++
}
function nextQ() {
  picked.value = null
  if (qi.value < d.questions.length - 1) qi.value++
  else phase.value = 'done'
}

function finish() {
  const score = correctCount.value / d.questions.length
  emit('done', { grade: score >= 0.99 ? 2 : score >= 0.6 ? 1 : 0, ms: Date.now() - t0, score: Math.round(score * 100) / 100 })
}

onBeforeUnmount(() => stop())
</script>

<template>
  <template v-if="phase === 'read'">
    <div class="card">
      <span class="pill">Діалог</span>
      <h2 style="margin-top: 8px">{{ d.title }}</h2>
      <p class="muted small">{{ d.contextUk }}</p>
      <div v-if="sound" class="row">
        <button class="btn" @click="playDialogue">{{ playing ? '⏹ Стоп' : '▶ Прослухати' }}</button>
        <button class="btn ghost small" @click="showText = !showText">{{ showText ? 'Сховати текст' : 'Показати текст' }}</button>
      </div>
      <div v-if="showText">
        <div v-for="(l, i) in d.lines" :key="i" class="dlg-line" :class="{ active: active === i }" @click="toggleUk(i)">
          <div class="sp">{{ d.speakers[l.s] }}</div>
          <div class="en">{{ l.en }}</div>
          <div v-if="openUk.has(i)" class="uk small">{{ l.uk }}</div>
        </div>
        <p class="muted small">Торкніться репліки, щоб побачити переклад.</p>
      </div>
      <p v-else class="muted small">Спершу послухайте без тексту — так тренується сприйняття на слух.</p>
    </div>
    <div class="bottom">
      <button class="btn primary block" @click="stop(); phase = 'quiz'">До запитань →</button>
    </div>
  </template>

  <template v-else-if="phase === 'quiz'">
    <div class="card">
      <span class="pill">Запитання {{ qi + 1 }} / {{ d.questions.length }}</span>
      <p class="bigtext" style="font-size: 1.2rem">{{ q.q }}</p>
    </div>
    <div class="options">
      <button
        v-for="(o, i) in q.options"
        :key="i"
        class="opt"
        :class="{ correct: picked !== null && i === q.answer, wrong: picked === i && i !== q.answer }"
        @click="pick(i)"
      >
        {{ o }}
      </button>
    </div>
    <div class="bottom">
      <button v-if="picked !== null" class="btn primary block" @click="nextQ">Далі →</button>
      <button class="btn ghost small" @click="phase = 'read'">← Перечитати діалог</button>
    </div>
  </template>

  <template v-else>
    <div class="feedback" :class="correctCount === d.questions.length ? 'good' : correctCount >= 2 ? 'mid' : 'bad'">
      <b>Правильних відповідей: {{ correctCount }} з {{ d.questions.length }}</b>
    </div>
    <div class="bottom">
      <button class="btn primary block" @click="finish">Далі →</button>
    </div>
  </template>
</template>
