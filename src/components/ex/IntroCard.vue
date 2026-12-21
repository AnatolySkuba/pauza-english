<script setup lang="ts">
import { computed, onMounted } from 'vue'
import type { Step } from '../../engine/session'
import type { ExResult, Mode } from '../../types'
import { clips } from '../../../shared/audio.js'
import { playAll } from '../../audio/player'
import { state } from '../../db/store'
import AudioBtn from '../AudioBtn.vue'

const props = defineProps<{ step: Step; mode: Mode }>()
const emit = defineEmits<{ done: [ExResult] }>()
const t0 = Date.now()
const it = props.step.item
const p = it.phrase
const v = it.vocab
const en = computed(() => (p ? p.en : v!.en))
const uk = computed(() => (p ? p.uk : v!.uk))
const mainClip = p ? clips.phraseEn(p) : clips.vocabEn(v!)
const sound = props.mode !== 'see'

onMounted(() => {
  if (sound && state.settings.autoplay) playAll(v ? [mainClip, clips.vocabExample(v)] : [mainClip], 500)
})
</script>

<template>
  <div class="card">
    <div class="row"><span class="pill">{{ p ? 'Нова фраза' : 'Нове слово' }}</span><span class="spacer" /><AudioBtn v-if="sound" :clip="mainClip" /><AudioBtn v-if="sound" :clip="mainClip" slow /></div>
    <p class="bigtext">{{ en }}</p>
    <p class="uk">{{ uk }}</p>
    <div v-if="p?.noteUk" class="note">💡 {{ p.noteUk }}</div>
    <div v-if="v" class="note">
      <div class="row"><span>{{ v.example }}</span><span class="spacer" /><AudioBtn v-if="sound" :clip="clips.vocabExample(v)" /></div>
      <div class="uk small">{{ v.exampleUk }}</div>
    </div>
    <p v-if="mode === 'speak'" class="muted small">🗣️ Повторіть уголос 2 рази — у тому ж темпі.</p>
  </div>
  <div class="bottom">
    <button class="btn primary block" @click="emit('done', { ms: Date.now() - t0 })">Далі →</button>
  </div>
</template>
