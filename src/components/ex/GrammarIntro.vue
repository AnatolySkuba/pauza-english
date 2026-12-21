<script setup lang="ts">
import type { Step } from '../../engine/session'
import type { ExResult, Mode } from '../../types'
import { clips } from '../../../shared/audio.js'
import AudioBtn from '../AudioBtn.vue'
import Md from '../Md.vue'

const props = defineProps<{ step: Step; mode: Mode }>()
const emit = defineEmits<{ done: [ExResult] }>()
const t0 = Date.now()
const g = props.step.item.grammar!
</script>

<template>
  <div class="card">
    <span class="pill">Граматика</span>
    <h2 style="margin-top: 8px">{{ g.titleUk }}</h2>
    <p class="muted small" style="margin-top: -4px">{{ g.title }}</p>
    <Md :text="g.explanationUk" />
    <h3>Приклади</h3>
    <div class="list">
      <div v-for="(x, i) in g.examples" :key="i" class="li">
        <div style="flex: 1">
          <div>{{ x.en }}</div>
          <div class="uk small">{{ x.uk }}</div>
        </div>
        <AudioBtn v-if="mode !== 'see'" :clip="clips.grammarExample(x)" />
      </div>
    </div>
  </div>
  <div class="bottom">
    <button class="btn primary block" @click="emit('done', { ms: Date.now() - t0 })">Зрозуміло →</button>
  </div>
</template>
