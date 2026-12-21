<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { allUnits, unitItems } from '../content'
import { srs } from '../db/store'

const router = useRouter()
const list = computed(() =>
  allUnits().map((u) => {
    const items = unitItems.value.get(u.id) || []
    return { u, total: items.length, introduced: items.filter((it) => srs.has(it.id)).length }
  }),
)
</script>

<template>
  <div class="screen">
    <div class="row">
      <button class="icon-btn" @click="router.push('/')">←</button>
      <h1>Уроки</h1>
    </div>
    <div class="list">
      <div v-for="x in list" :key="x.u.id" class="card" @click="router.push(`/unit/${x.u.id}`)">
        <div class="row">
          <span class="pill">{{ x.u.id === 'me' ? '🔒 особисте' : `Юніт ${x.u.order} · ${x.u.level}` }}</span>
          <span class="spacer" />
          <span class="small muted">{{ x.introduced }}/{{ x.total }}</span>
        </div>
        <h2 style="margin: 8px 0 0">{{ x.u.titleUk }}</h2>
        <div class="muted small">{{ x.u.title }}</div>
        <div class="progress" style="margin-top: 10px"><div :style="{ width: (x.introduced / Math.max(1, x.total)) * 100 + '%' }" /></div>
      </div>
    </div>
  </div>
</template>
