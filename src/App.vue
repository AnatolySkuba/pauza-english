<script setup lang="ts">
import { state } from './db/store'
</script>

<template>
  <router-view v-if="state.ready" v-slot="{ Component, route }">
    <component :is="Component" :key="route.fullPath" />
  </router-view>
  <div v-else class="screen" style="justify-content: center; align-items: center">
    <p class="muted">Pauza…</p>
  </div>
</template>
