<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { MODES, MODE_ORDER } from '../modes'
import type { Mode } from '../types'
import { events, newToday, plan, srs, state, APP_VERSION } from '../db/store'
import { items, orderedCourseUnits, packs, unitItems } from '../content'
import { audioState } from '../audio/player'
import { dailyActivity, dayKey, streak } from '../../shared/stats.js'

const router = useRouter()

function start(m: Mode) {
  router.push(m === 'hear' ? '/listen' : `/session/${m}`)
}

const daily = computed(() => dailyActivity(events))
const today = computed(() => daily.value.find((d) => d.day === dayKey(Date.now())))
const streakDays = computed(() => streak(daily.value))
const dueNow = computed(() => {
  const now = Date.now()
  let n = 0
  for (const s of srs.values()) {
    const it = items.value.get(s.id)
    if (it && it.kind !== 'grammarIntro' && s.due <= now) n++
  }
  return n
})

/** First course unit with items not yet introduced. */
const current = computed(() => {
  for (const u of orderedCourseUnits(plan.value)) {
    const list = unitItems.value.get(u.id) || []
    const introduced = list.filter((it) => srs.has(it.id)).length
    if (introduced < list.length) return { unit: u, introduced, total: list.length }
  }
  return null
})
const personal = computed(() =>
  packs.value.map((u) => {
    const list = unitItems.value.get(u.id) || []
    return { unit: u, introduced: list.filter((it) => srs.has(it.id)).length, total: list.length }
  }),
)
const standalone = window.matchMedia('(display-mode: standalone)').matches
</script>

<template>
  <div class="screen">
    <div class="row">
      <h1>Pauza</h1>
      <span class="pill">англійська для IT</span>
      <span class="spacer" />
      <button class="icon-btn" aria-label="Налаштування" @click="router.push('/settings')">⚙️</button>
    </div>

    <div class="grid2">
      <button v-for="m in MODE_ORDER" :key="m" class="mode-btn" @click="start(m)">
        <span class="ico">{{ MODES[m].icon }}</span>
        <span>
          <div class="t">{{ MODES[m].title }}</div>
          <div class="s">{{ MODES[m].sub }}</div>
        </span>
      </button>
    </div>

    <div class="card row" style="justify-content: space-around; text-align: center" @click="router.push('/progress')">
      <div class="stat"><b>{{ Math.round((today?.ms || 0) / 60000) }}</b><span class="small muted">хв сьогодні</span></div>
      <div class="stat"><b>{{ streakDays }}</b><span class="small muted">днів поспіль</span></div>
      <div class="stat"><b>{{ dueNow }}</b><span class="small muted">на повтор</span></div>
      <div class="stat"><b>{{ newToday() }}/{{ state.settings.newPerDay }}</b><span class="small muted">нових</span></div>
    </div>

    <div v-if="current" class="card" @click="router.push(`/unit/${current.unit.id}`)">
      <div class="row">
        <span class="pill">Юніт {{ current.unit.order }} · {{ current.unit.level }}</span><span class="spacer" /><span class="small muted">{{ current.introduced }}/{{ current.total }}</span>
      </div>
      <h2 style="margin: 8px 0 2px">{{ current.unit.titleUk }}</h2>
      <div class="muted small">{{ current.unit.title }}</div>
      <div class="progress" style="margin-top: 10px"><div :style="{ width: (current.introduced / current.total) * 100 + '%' }" /></div>
    </div>

    <div v-for="p in personal" :key="p.unit.id" class="card" @click="router.push(`/unit/${p.unit.id}`)">
      <div class="row"><span class="pill">🔒 особисте</span><span class="spacer" /><span class="small muted">{{ p.introduced }}/{{ p.total }}</span></div>
      <h2 style="margin: 8px 0 2px">{{ p.unit.titleUk }}</h2>
      <div class="progress" style="margin-top: 10px"><div :style="{ width: (p.introduced / Math.max(1, p.total)) * 100 + '%' }" /></div>
    </div>

    <div class="grid2">
      <button class="btn" @click="router.push('/progress')">📈 Прогрес</button>
      <button class="btn" @click="router.push('/units')">📚 Уроки</button>
    </div>

    <p v-if="audioState.prefetch.total && audioState.prefetch.done < audioState.prefetch.total" class="small muted center">
      Завантаження аудіо для офлайну: {{ audioState.prefetch.done }}/{{ audioState.prefetch.total }}
    </p>
    <p v-if="!standalone" class="note small">📲 Встановіть застосунок: меню Chrome ⋮ → «Додати на головний екран». Потім довге натискання на іконку дає 4 швидкі режими.</p>
    <p class="small muted center" style="margin-top: auto">v{{ APP_VERSION }}</p>
  </div>
</template>
