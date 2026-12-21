<script setup lang="ts">
import { state } from './db/store'
</script>

<template>
  <router-view v-if="state.ready" />
  <div v-else class="screen" style="justify-content: center; align-items: center">
    <p class="muted">Pauza…</p>
  </div>
</template>
