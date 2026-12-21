<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Step } from '../../engine/session'
import type { ExResult, Mode } from '../../types'
import { clips } from '../../../shared/audio.js'
import { play } from '../../audio/player'
import AudioBtn from '../AudioBtn.vue'
import Md from '../Md.vue'

const props = defineProps<{ step: Step; mode: Mode }>()
const emit = defineEmits<{ done: [ExResult] }>()

const t0 = Date.now()
const s = props.step
const it = s.item
const target = s.target || []
const pool = s.pool || []
const used = ref<boolean[]>(pool.map(() => false))
const built = ref<string[]>([])
const shakeIdx = ref(-1)
const mistakes = ref(0)
const gaveUp = ref(false)
const showUk = ref(s.ex !== 'listen_tiles')
let ms = 0
const sound = props.mode !== 'see'

const order = it.kind === 'grammar' && it.exercise?.type === 'order' ? it.exercise : null
const uk = order ? order.uk : it.phrase ? it.phrase.uk : it.vocab?.uk || ''
const fullEn = order ? order.answer : it.phrase ? it.phrase.en : ''
const clip = order ? clips.orderAnswer(order) : it.phrase ? clips.phraseEn(it.phrase) : null

const finished = computed(() => built.value.length === target.length || gaveUp.value)
const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '')

onMounted(() => {
  if (clip && sound && s.ex === 'listen_tiles') play(clip)
})

function tap(i: number) {
  if (finished.value || used.value[i]) return
  const expected = target[built.value.length]
  if (norm(pool[i]) === norm(expected)) {
    used.value[i] = true
    built.value.push(expected)
    if (built.value.length === target.length) complete()
  } else {
    mistakes.value++
    shakeIdx.value = i
    setTimeout(() => (shakeIdx.value = -1), 320)
  }
}

function complete() {
  ms = Date.now() - t0
  showUk.value = true
  if (clip && sound) play(clip)
}

function giveUp() {
  gaveUp.value = true
  built.value = [...target]
  complete()
}

const grade = computed(() => (gaveUp.value ? 0 : mistakes.value === 0 ? 2 : mistakes.value <= 2 ? 1 : 0))
</script>

<template>
  <div class="card">
    <div class="row">
      <span class="pill">{{ s.ex === 'listen_tiles' ? 'Прослухайте й складіть речення' : 'Складіть речення англійською' }}</span>
      <span class="spacer" />
      <AudioBtn v-if="clip && sound && (s.ex === 'listen_tiles' || finished)" :clip="clip" />
      <AudioBtn v-if="clip && sound && s.ex === 'listen_tiles'" :clip="clip" slow />
    </div>
    <p v-if="showUk" class="bigtext" style="font-size: 1.2rem">{{ uk }}</p>
    <button v-else class="btn small ghost" @click="showUk = true">Показати переклад</button>
    <div class="answer-line">
      <span v-for="(w, i) in built" :key="i">{{ w }}</span>
    </div>
  </div>

  <div class="tiles">
    <button v-for="(w, i) in pool" :key="i" class="tile" :class="{ used: used[i], shake: shakeIdx === i }" @click="tap(i)">{{ w }}</button>
  </div>

  <div v-if="finished" class="feedback" :class="grade === 2 ? 'good' : grade === 1 ? 'mid' : 'bad'">
    <b>{{ gaveUp ? 'Правильна відповідь:' : grade === 2 ? 'Чудово!' : `Готово, помилок: ${mistakes}` }}</b>
    <div style="margin-top: 6px">{{ fullEn }}</div>
    <Md v-if="order?.explanationUk" class="small" style="margin-top: 6px" :text="order.explanationUk" />
  </div>

  <div class="bottom">
    <button v-if="!finished" class="btn ghost block" @click="giveUp">Не знаю — показати</button>
    <button v-else class="btn primary block" @click="emit('done', { grade, ms, extra: { mistakes } })">Далі →</button>
  </div>
</template>
