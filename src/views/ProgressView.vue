<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { events, srs, exportData } from '../db/store'
import { allUnits, items, unitItems } from '../content'
import { accuracyByExercise, dailyActivity, dayKey, DAY_MS, srsSummary, streak, weakItems } from '../../shared/stats.js'
import { MODES } from '../modes'
import type { Mode } from '../types'

const router = useRouter()
const daily = computed(() => dailyActivity(events))
const byDay = computed(() => new Map(daily.value.map((d) => [d.day, d])))
const now = Date.now()

const last14 = computed(() =>
  Array.from({ length: 14 }, (_, i) => {
    const day = dayKey(now - (13 - i) * DAY_MS)
    const d = byDay.value.get(day)
    return { day, d, min: (d?.ms || 0) / 60000 }
  }),
)
const maxMin = computed(() => Math.max(5, ...last14.value.map((x) => x.min)))
const week = computed(() => last14.value.slice(7).reduce((a, x) => a + x.min, 0))
const prevWeek = computed(() => last14.value.slice(0, 7).reduce((a, x) => a + x.min, 0))
const total = computed(() => daily.value.reduce((a, d) => a + d.ms, 0) / 60000)

/** learnable items only (grammar explanation cards are tracked but not "learned") */
const learnable = computed(() => [...srs.values()].filter((s) => !s.id.endsWith('.g')))
const summary = computed(() => srsSummary(learnable.value, (id) => items.value.get(id)?.unitId ?? id.split('.')[0], now))

const SKILLS: { title: string; ex: string[] }[] = [
  { title: '📖 Розуміння', ex: ['recognize', 'reverse', 'cloze'] },
  { title: '👂 Аудіювання', ex: ['listen_choice', 'listen_tiles', 'dialogue'] },
  { title: '🧩 Побудова речень', ex: ['recall_tiles', 'grammar_order'] },
  { title: '📐 Граматика', ex: ['grammar_choice', 'grammar_order'] },
  { title: '🗣️ Говоріння', ex: ['shadow', 'speak_translate'] },
  { title: '🎤 Співбесіда', ex: ['interview_read', 'interview_speak'] },
]
function skillRows(from: number, to: number) {
  const acc = accuracyByExercise(events, from, to)
  return SKILLS.map((s) => {
    let n = 0
    let score = 0
    for (const e of s.ex) {
      const r = acc[e]
      if (r) {
        n += r.n
        score += r.score
      }
    }
    return { title: s.title, n, acc: n ? score / n : null }
  })
}
const skillsNow = computed(() => skillRows(now - 7 * DAY_MS, Infinity))
const skillsPrev = computed(() => skillRows(now - 14 * DAY_MS, now - 7 * DAY_MS))

const weak = computed(() =>
  weakItems(events, srs as unknown as Map<string, any>, 10).map((w) => {
    const it = items.value.get(w.id)
    const text = it?.phrase?.en || it?.vocab?.en || (it?.exercise?.type === 'choice' ? it.exercise.prompt : it?.exercise?.answer) || it?.interview?.q || w.id
    return { ...w, text }
  }),
)

const units = computed(() =>
  allUnits().map((u) => {
    const list = (unitItems.value.get(u.id) || []).filter((it) => it.kind !== 'grammarIntro')
    const r = summary.value.units[u.id]
    return { u, total: list.length, introduced: r?.introduced || 0, mature: r?.mature || 0 }
  }),
)

const listenMin = computed(() => daily.value.reduce((a, d) => a + d.byMode.hear, 0) / 60000)

async function doExport() {
  const data = await exportData()
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
  const name = `pauza-progress-${new Date().toISOString().slice(0, 10)}.json`
  const file = new File([blob], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
      return
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return // the learner cancelled — don't download
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`)
</script>

<template>
  <div class="screen">
    <div class="row">
      <button class="icon-btn" @click="router.push('/')">←</button>
      <h1>Прогрес</h1>
    </div>

    <div class="card row" style="justify-content: space-around; text-align: center">
      <div class="stat"><b>{{ Math.round(week) }}</b><span class="small muted">хв за 7 днів</span></div>
      <div class="stat"><b>{{ streak(daily) }}</b><span class="small muted">днів поспіль</span></div>
      <div class="stat"><b>{{ learnable.length }}</b><span class="small muted">вивчається</span></div>
      <div class="stat"><b>{{ summary.total.mature }}</b><span class="small muted">засвоєно</span></div>
    </div>

    <div class="card">
      <h2>Хвилини за 14 днів</h2>
      <div class="bars">
        <div v-for="x in last14" :key="x.day" class="b" :title="`${x.day}: ${Math.round(x.min)} хв`" :style="{ height: Math.max(2, (x.min / maxMin) * 100) + '%' }">
          <template v-if="x.d">
            <div v-for="m in ['speak', 'seehear', 'see', 'hear']" :key="m" :class="`seg-${m}`" :style="{ height: (x.d.byMode[m as Mode] / Math.max(1, x.d.ms)) * 100 + '%' }" />
          </template>
        </div>
      </div>
      <div class="legend" style="margin-top: 8px">
        <span v-for="m in ['speak', 'seehear', 'see', 'hear']" :key="m"><i :class="`seg-${m}`" />{{ MODES[m as Mode].title }}</span>
      </div>
      <p class="small muted">Попередні 7 днів: {{ Math.round(prevWeek) }} хв · усього: {{ Math.round(total) }} хв · слухання: {{ Math.round(listenMin) }} хв</p>
    </div>

    <div class="card">
      <h2>Навички (точність)</h2>
      <div class="list">
        <div v-for="(s, i) in skillsNow" :key="s.title" class="li">
          <span style="flex: 1">{{ s.title }}</span>
          <b>{{ pct(s.acc) }}</b>
          <span class="small muted" style="width: 92px; text-align: right">було {{ pct(skillsPrev[i].acc) }} · {{ s.n }}×</span>
        </div>
      </div>
      <p class="small muted">Останні 7 днів порівняно з попередніми 7.</p>
    </div>

    <div v-if="weak.length" class="card">
      <div class="row"><h2 style="margin: 0">Складні місця</h2><span class="spacer" /><button class="btn small primary" @click="router.push({ path: '/session/see', query: { focus: weak.map((w) => w.id).join(',') } })">Потренувати</button></div>
      <div class="list">
        <div v-for="w in weak" :key="w.id" class="li small">
          <span style="flex: 1">{{ w.text }}</span><span class="muted">{{ Math.round(w.recentAccuracy * 100) }}% · {{ w.n }}×</span>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>Юніти</h2>
      <div class="list">
        <div v-for="x in units" :key="x.u.id" class="li" @click="router.push(`/unit/${x.u.id}`)">
          <div style="flex: 1">
            <div class="small">{{ x.u.id === 'me' ? '🔒' : x.u.order + '.' }} {{ x.u.titleUk }}</div>
            <div class="progress" style="margin-top: 6px"><div :style="{ width: (x.introduced / Math.max(1, x.total)) * 100 + '%' }" /></div>
          </div>
          <span class="small muted">{{ x.introduced }}/{{ x.total }} · ✓{{ x.mature }}</span>
        </div>
      </div>
    </div>

    <div class="bottom">
      <button class="btn block" @click="doExport">⬇️ Експортувати дані (JSON)</button>
      <p class="small muted center">Для аналізу на Mac: підключіть телефон кабелем — <code>npm run device:pull</code>.</p>
    </div>
  </div>
</template>
