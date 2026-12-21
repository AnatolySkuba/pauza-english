import { createApp } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import App from './App.vue'
import { router } from './router'
import './styles.css'
import { initStore, plan, srs } from './db/store'
import { initAudio, prefetchUnit } from './audio/player'
import { installBridge } from './bridge'
import { orderedCourseUnits, packs, unitItems } from './content'

registerSW({ immediate: true })

const app = createApp(App)
app.use(router)
app.mount('#app')

async function boot() {
  await initStore()
  installBridge()
  await initAudio()
  // cache audio of the current and the next unit for offline use
  const units = orderedCourseUnits(plan.value)
  const idx = Math.max(0, units.findIndex((u) => (unitItems.value.get(u.id) || []).some((it) => !srs.has(it.id))))
  const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn) : setTimeout(fn, 2000))
  idle(async () => {
    for (const u of units.slice(idx, idx + 2)) await prefetchUnit(u)
    for (const p of packs.value) void p // personal audio is already on the device
  })
}
boot().catch((e) => {
  console.error(e)
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f05252;padding:16px;white-space:pre-wrap">${String(e?.stack || e)}</pre>`)
})
