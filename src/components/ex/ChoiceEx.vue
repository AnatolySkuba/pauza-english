<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Step } from '../../engine/session'
import type { ExResult, Mode } from '../../types'
import { clips } from '../../../shared/audio.js'
import { play } from '../../audio/player'
import { state } from '../../db/store'
import AudioBtn from '../AudioBtn.vue'
import Md from '../Md.vue'

const props = defineProps<{ step: Step; mode: Mode }>()
const emit = defineEmits<{ done: [ExResult] }>()

const t0 = Date.now()
const s = props.step
const it = s.item
const chosen = ref<number | null>(null)
let ms = 0
const sound = props.mode !== 'see'

const grammar = s.ex === 'grammar_choice' && it.exercise?.type === 'choice' ? it.exercise : null
const options = computed(() => (grammar ? grammar.options : s.options || []))
const answer = computed(() => (grammar ? grammar.answer : (s.answerIndex ?? 0)))

const clip = it.phrase ? clips.phraseEn(it.phrase) : it.vocab ? (s.ex === 'cloze' ? clips.vocabExample(it.vocab) : clips.vocabEn(it.vocab)) : null

const title = computed(() => {
  switch (s.ex) {
    case 'recognize':
      return 'Що це означає?'
    case 'reverse':
      return 'Як сказати англійською?'
    case 'listen_choice':
      return 'Прослухайте й оберіть переклад'
    case 'cloze':
      return 'Заповніть пропуск'
    default:
      return 'Оберіть правильний варіант'
  }
})

const fullEn = computed(() => (it.phrase ? it.phrase.en : it.vocab ? (s.ex === 'cloze' ? it.vocab.example : it.vocab.en) : ''))
const fullUk = computed(() => (it.phrase ? it.phrase.uk : it.vocab ? (s.ex === 'cloze' ? it.vocab.exampleUk : it.vocab.uk) : ''))

onMounted(() => {
  if (clip && sound && (s.ex === 'listen_choice' || (s.ex === 'recognize' && state.settings.autoplay))) play(clip)
})

function choose(i: number) {
  if (chosen.value !== null) return
  chosen.value = i
  ms = Date.now() - t0
  if (clip && sound && s.ex !== 'grammar_choice') play(clip)
}

const correct = computed(() => chosen.value === answer.value)

function next() {
  emit('done', { grade: correct.value ? 2 : 0, ms, extra: correct.value ? undefined : { chose: options.value[chosen.value!] } })
}
</script>

<template>
  <div class="card">
    <div class="row">
      <span class="pill">{{ title }}</span><span class="spacer" />
      <AudioBtn v-if="clip && sound && s.ex !== 'reverse' && s.ex !== 'grammar_choice' && (chosen !== null || s.ex !== 'cloze')" :clip="clip" />
    </div>
    <template v-if="s.ex === 'listen_choice'">
      <div class="center" style="padding: 18px 0">
        <button class="mic" aria-label="Прослухати" @click="clip && play(clip)">▶</button>
        <p v-if="chosen !== null" class="bigtext">{{ fullEn }}</p>
        <AudioBtn v-if="clip" :clip="clip" slow label="повільно" />
      </div>
    </template>
    <p v-else-if="s.ex === 'cloze'" class="bigtext">{{ s.clozeText }}</p>
    <p v-else-if="grammar" class="bigtext">{{ grammar.prompt }}</p>
    <p v-else class="bigtext">{{ s.prompt }}</p>
    <p v-if="s.ex === 'cloze'" class="uk small">{{ fullUk }}</p>
  </div>

  <div class="options">
    <button
      v-for="(o, i) in options"
      :key="i"
      class="opt"
      :class="{ correct: chosen !== null && i === answer, wrong: chosen === i && i !== answer }"
      @click="choose(i)"
    >
      {{ o }}
    </button>
  </div>

  <div v-if="chosen !== null" class="feedback" :class="correct ? 'good' : 'bad'">
    <b>{{ correct ? 'Правильно!' : 'Не зовсім.' }}</b>
    <div v-if="s.ex !== 'grammar_choice'" class="small" style="margin-top: 6px">
      <div>{{ fullEn }}</div>
      <div class="uk">{{ fullUk }}</div>
    </div>
    <Md v-if="grammar" class="small" style="margin-top: 6px" :text="grammar.explanationUk" />
  </div>

  <div class="bottom">
    <button v-if="chosen !== null" class="btn primary block" @click="next">Далі →</button>
  </div>
</template>
