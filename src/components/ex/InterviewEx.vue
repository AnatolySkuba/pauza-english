<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Step } from '../../engine/session'
import type { ExResult, Grade, Mode } from '../../types'
import { clips } from '../../../shared/audio.js'
import { containsPhrase } from '../../../shared/text.js'
import { play, stop } from '../../audio/player'
import { listen, speechErrorUk, speechSupported, type Recognition } from '../../speech/recognizer'
import AudioBtn from '../AudioBtn.vue'

const props = defineProps<{ step: Step; mode: Mode }>()
const emit = defineEmits<{ done: [ExResult] }>()

const t0 = Date.now()
const q = props.step.item.interview!
const speak = props.mode === 'speak' && speechSupported()
const sound = props.mode !== 'see'
const showUk = ref(false)
const revealed = ref(false)
const listening = ref(false)
const transcript = ref('')
const error = ref('')
let rec: Recognition | null = null

const used = computed(() => q.keyPhrases.map((k) => ({ k, hit: !!transcript.value && containsPhrase(transcript.value, k) })))
const coverage = computed(() => (q.keyPhrases.length ? used.value.filter((x) => x.hit).length / q.keyPhrases.length : 0))

/** Model answer split into plain/key-phrase chunks for highlighting. */
const chunks = computed(() => {
  let parts: { t: string; kp?: boolean; hit?: boolean }[] = [{ t: q.answer }]
  for (const { k, hit } of used.value) {
    const next: typeof parts = []
    for (const p of parts) {
      if (p.kp) {
        next.push(p)
        continue
      }
      const i = p.t.toLowerCase().indexOf(k.toLowerCase())
      if (i < 0) {
        next.push(p)
        continue
      }
      next.push({ t: p.t.slice(0, i) }, { t: p.t.slice(i, i + k.length), kp: true, hit }, { t: p.t.slice(i + k.length) })
    }
    parts = next
  }
  return parts
})

onMounted(() => {
  if (props.mode === 'speak') play(clips.interviewQ(q))
})
onBeforeUnmount(() => {
  rec?.abort()
  stop()
})

async function toggleMic() {
  if (listening.value) {
    rec?.stop()
    return
  }
  stop()
  error.value = ''
  listening.value = true
  rec = listen({ lang: 'en-US', continuous: true, maxMs: 120000, onInterim: (t) => (transcript.value = t) })
  const r = await rec.result
  listening.value = false
  if (r.alternatives.length) transcript.value = r.alternatives[0]
  if (!transcript.value) {
    error.value = speechErrorUk(r.error)
    return // stay on the question: the learner can retry or reveal the model answer
  }
  revealed.value = true
}

function rate(g: Grade) {
  emit('done', {
    grade: g,
    ms: Date.now() - t0,
    score: transcript.value ? Math.round(coverage.value * 100) / 100 : undefined,
    heard: transcript.value ? transcript.value.slice(0, 1500) : undefined,
    extra: { selfRated: true, words: transcript.value ? transcript.value.split(/\s+/).length : 0 },
  })
}
</script>

<template>
  <div class="card">
    <div class="row">
      <span class="pill">Співбесіда</span><span class="spacer" />
      <AudioBtn v-if="sound" :clip="clips.interviewQ(q)" />
    </div>
    <p class="bigtext" style="font-size: 1.25rem">{{ q.q }}</p>
    <p v-if="showUk" class="uk small">{{ q.qUk }}</p>
    <button v-else class="btn small ghost" @click="showUk = true">Переклад</button>
    <div class="note small" style="margin-top: 8px">💡 {{ q.tipsUk }}</div>
  </div>

  <template v-if="speak && !revealed">
    <button class="mic" :class="{ on: listening }" @click="toggleMic">{{ listening ? '■' : '🎤' }}</button>
    <p class="center muted small">{{ listening ? 'Говоріть… натисніть ■, коли закінчите' : 'Відповідайте вголос (до 2 хв)' }}</p>
    <p v-if="transcript" class="small">{{ transcript }}</p>
    <p v-if="error" class="center small" style="color: var(--warn)">{{ error }}</p>
  </template>
  <p v-else-if="!revealed" class="muted center small">Подумки сформулюйте відповідь (або проговоріть пошепки), потім подивіться зразок.</p>

  <template v-if="revealed">
    <div v-if="transcript" class="card small">
      <b>Ваша відповідь</b> <span class="muted">({{ transcript.split(/\s+/).length }} слів)</span>
      <p>{{ transcript }}</p>
      <div>
        Ключові фрази: <span v-for="u in used" :key="u.k" class="kp" :class="{ hit: u.hit }" style="margin-right: 6px">{{ u.hit ? '✓' : '·' }} {{ u.k }}</span>
      </div>
    </div>
    <div class="card">
      <div class="row"><b>Зразок відповіді</b><span class="spacer" /><AudioBtn v-if="sound" :clip="clips.interviewAnswer(q)" /></div>
      <p>
        <template v-for="(c, i) in chunks" :key="i"><span v-if="c.kp" class="kp" :class="{ hit: c.hit }">{{ c.t }}</span><template v-else>{{ c.t }}</template></template>
      </p>
      <div v-if="q.followUps?.length" class="small muted">Можливі уточнення: {{ q.followUps.join(' · ') }}</div>
    </div>
  </template>

  <div class="bottom">
    <button v-if="!revealed" class="btn block" :class="speak ? 'ghost' : 'primary'" @click="rec?.abort(); listening = false; revealed = true">Показати зразок</button>
    <template v-else>
      <p class="center muted small" style="margin: 0">Наскільки впевнено ви відповіли б?</p>
      <div class="grid2">
        <button class="btn" @click="rate(0)">😕 Важко</button>
        <button class="btn" @click="rate(1)">🤔 Так собі</button>
        <button class="btn" @click="rate(2)">🙂 Добре</button>
        <button class="btn primary" @click="rate(3)">😎 Легко</button>
      </div>
    </template>
  </div>
</template>
