<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Step } from '../../engine/session'
import type { ExResult, Grade, Mode } from '../../types'
import { clips } from '../../../shared/audio.js'
import { bestMatch } from '../../../shared/text.js'
import { play, stop } from '../../audio/player'
import { listen, speechErrorUk, speechSupported, type Recognition } from '../../speech/recognizer'
import AudioBtn from '../AudioBtn.vue'

const props = defineProps<{ step: Step; mode: Mode }>()
const emit = defineEmits<{ done: [ExResult] }>()

const t0 = Date.now()
const s = props.step
const it = s.item
const p = it.phrase
const v = it.vocab
const shadow = s.ex === 'shadow'
// vocab: shadow the example sentence, translate the term
const en = p ? p.en : shadow ? v!.example : v!.en
const uk = p ? p.uk : shadow ? v!.exampleUk : v!.uk
const accepted = [en, ...(p?.alt || [])]
const clip = p ? clips.phraseEn(p) : shadow ? clips.vocabExample(v!) : clips.vocabEn(v!)

const supported = speechSupported()
const listening = ref(false)
const interim = ref('')
const error = ref('')
const attempts = ref<{ score: number; heard: string; matched: boolean[]; words: string[] }[]>([])
const revealed = ref(shadow)
let rec: Recognition | null = null
let ms = 0

const best = computed(() => attempts.value.reduce((a, b) => (b.score > (a?.score ?? -1) ? b : a), null as null | (typeof attempts.value)[number]))
const last = computed(() => attempts.value[attempts.value.length - 1])
const passed = computed(() => (best.value?.score ?? 0) >= 0.85)

onMounted(() => {
  if (shadow) play(clip)
})
onBeforeUnmount(() => {
  rec?.abort()
  stop()
})

async function start() {
  if (listening.value) {
    rec?.stop()
    return
  }
  stop()
  error.value = ''
  interim.value = ''
  listening.value = true
  rec = listen({ lang: 'en-US', maxMs: 15000, onInterim: (t) => (interim.value = t) })
  const r = await rec.result
  listening.value = false
  if (!r.alternatives.length) {
    error.value = speechErrorUk(r.error)
    return
  }
  const m = bestMatch(accepted, r.alternatives)
  attempts.value.push({ score: m.score, heard: m.heardText, matched: m.matched, words: m.expected })
  if (!ms) ms = Date.now() - t0
  revealed.value = true
}

function gradeOf(): Grade {
  const b = best.value
  if (!b) return 0
  const g: Grade = b.score >= 0.85 ? 2 : b.score >= 0.6 ? 1 : 0
  // translated correctly only after a failed first try → "hard"
  if (!shadow && g === 2 && attempts.value[0].score < 0.6) return 1
  return g
}

function finish() {
  const b = best.value
  emit('done', { grade: gradeOf(), ms: ms || Date.now() - t0, score: b ? Math.round(b.score * 100) / 100 : 0, heard: b?.heard, extra: { attempts: attempts.value.length, target: en } })
}

function selfGrade(ok: boolean) {
  emit('done', { grade: ok ? 2 : 0, ms: Date.now() - t0, extra: { selfGraded: true, target: en } })
}
</script>

<template>
  <div class="card">
    <div class="row">
      <span class="pill">{{ shadow ? 'Послухайте й повторіть' : 'Скажіть англійською' }}</span>
      <span class="spacer" />
      <AudioBtn v-if="revealed" :clip="clip" />
      <AudioBtn v-if="revealed" :clip="clip" slow />
    </div>
    <template v-if="shadow">
      <p class="bigtext">{{ en }}</p>
      <p class="uk small">{{ uk }}</p>
    </template>
    <template v-else>
      <p class="bigtext">{{ uk }}</p>
      <p v-if="revealed" class="small">→ {{ en }}</p>
    </template>
  </div>

  <template v-if="supported">
    <button class="mic" :class="{ on: listening }" :aria-label="listening ? 'Зупинити' : 'Говорити'" @click="start">{{ listening ? '■' : '🎤' }}</button>
    <p class="center muted small">{{ listening ? interim || 'Слухаю…' : attempts.length ? 'Натисніть, щоб спробувати ще раз' : 'Натисніть і говоріть' }}</p>
    <p v-if="error" class="center small" style="color: var(--warn)">{{ error }}</p>

    <div v-if="last" class="feedback" :class="last.score >= 0.85 ? 'good' : last.score >= 0.6 ? 'mid' : 'bad'">
      <div>
        <span v-for="(w, i) in last.words" :key="i" :class="last.matched[i] ? 'w-ok' : 'w-miss'">{{ w }} </span>
      </div>
      <div class="small muted" style="margin-top: 6px">Почуто: «{{ last.heard }}» · {{ Math.round(last.score * 100) }}%</div>
    </div>
  </template>
  <div v-else class="note">
    Розпізнавання мови недоступне в цьому браузері. Скажіть уголос і оцініть себе.
    <div v-if="!revealed"><button class="btn small" style="margin-top: 8px" @click="revealed = true">Показати відповідь</button></div>
  </div>

  <div class="bottom">
    <template v-if="!supported && revealed">
      <div class="grid2">
        <button class="btn" @click="selfGrade(false)">✗ Не вийшло</button>
        <button class="btn primary" @click="selfGrade(true)">✓ Вийшло</button>
      </div>
    </template>
    <button v-if="attempts.length" class="btn block" :class="passed || attempts.length >= 3 ? 'primary' : ''" @click="finish">Далі →</button>
    <button v-if="!attempts.length" class="btn ghost block" @click="emit('done', { ms: Date.now() - t0, skipped: true, switchMode: 'seehear' })">Не можу говорити зараз</button>
  </div>
</template>
