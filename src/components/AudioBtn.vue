<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ClipDesc } from '../../shared/audio.js'
import { audioState, play, stop } from '../audio/player'
import { state } from '../db/store'

const props = defineProps<{ clip: ClipDesc; label?: string; slow?: boolean }>()
const mine = ref(false)
const active = computed(() => mine.value && audioState.playing === props.clip.key)

async function toggle() {
  if (active.value) return stop()
  mine.value = true
  await play(props.clip, { rate: props.slow ? 0.75 : state.settings.slowAudio ? 0.85 : 1 })
  mine.value = false
}
</script>

<template>
  <button class="btn small ghost" :aria-label="label || (slow ? 'Повільно' : 'Прослухати')" @click.stop="toggle">
    {{ active ? '⏹' : slow ? '🐢' : '🔊' }}<span v-if="label"> {{ label }}</span>
  </button>
</template>
