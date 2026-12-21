<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { APP_VERSION, events, plan, removePack, resetProgress, srs, state } from '../db/store'
import { packs } from '../content'
import { audioState } from '../audio/player'

const router = useRouter()
const confirmReset = ref(0)

function setNew(v: string) {
  const n = Math.round(Number(v))
  state.settings.newPerDay = Number.isFinite(n) ? Math.min(60, Math.max(0, n)) : state.settings.newPerDay
}

async function reset() {
  if (confirmReset.value < 2) {
    confirmReset.value++
    return
  }
  await resetProgress()
  confirmReset.value = 0
  router.push('/')
}
</script>

<template>
  <div class="screen">
    <div class="row">
      <button class="icon-btn" @click="router.push('/')">←</button>
      <h1>Налаштування</h1>
    </div>

    <div class="card list">
      <label class="li">
        <span style="flex: 1">Тривалість сесії</span>
        <select v-model.number="state.settings.sessionMinutes">
          <option v-for="m in [2, 3, 5, 10, 15]" :key="m" :value="m">{{ m }} хв</option>
        </select>
      </label>
      <label class="li">
        <span style="flex: 1">Нових елементів на день</span>
        <input :value="state.settings.newPerDay" type="number" min="0" max="60" inputmode="numeric" style="width: 80px" @change="setNew(($event.target as HTMLInputElement).value)" />
      </label>
      <label class="li">
        <span style="flex: 1">Автоматично програвати аудіо</span>
        <input v-model="state.settings.autoplay" type="checkbox" />
      </label>
      <label class="li">
        <span style="flex: 1">Повільніше аудіо (0.8×)</span>
        <input v-model="state.settings.slowAudio" type="checkbox" />
      </label>
      <label class="li">
        <span style="flex: 1">Показувати переклад у режимі 🎧</span>
        <input v-model="state.settings.showTranslationInHear" type="checkbox" />
      </label>
    </div>

    <div class="card small">
      <h2>Дані</h2>
      <p>Елементів у повторенні: {{ srs.size }} · подій у журналі: {{ events.length }}</p>
      <p>Аудіо: {{ audioState.available.size }} кліпів у застосунку, {{ audioState.local.size }} особистих</p>
      <p>Постійне сховище: {{ state.persisted ? 'так ✓' : 'ні (браузер може очистити дані при нестачі місця — встановіть застосунок)' }}</p>
      <p>План: {{ plan.updated }} · {{ plan.newPerDay }} нових/день<span v-if="plan.notes"> · {{ plan.notes }}</span></p>
      <div v-for="p in packs" :key="p.id" class="li">
        <span style="flex: 1">🔒 {{ p.title }} ({{ p.phrases.length }} фраз, {{ p.interview.length }} питань)</span>
        <button class="btn small ghost" @click="removePack(p.id)">Видалити</button>
      </div>
      <p class="muted">Особисті пакети завантажуються з Mac через USB (<code>npm run device:push</code>) і зберігаються лише на цьому телефоні.</p>
    </div>

    <div class="card small">
      <h2>Скинути прогрес</h2>
      <p class="muted">Видаляє історію відповідей та повторень на цьому пристрої.</p>
      <button class="btn small" @click="reset">{{ ['Скинути…', 'Точно?', 'Так, видалити все'][confirmReset] }}</button>
    </div>
    <p class="small muted center">Pauza v{{ APP_VERSION }}</p>
  </div>
</template>
