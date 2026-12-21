// window.pauza — automation API used by tools/device/*.mjs over the Chrome DevTools Protocol (USB).
// Lets the Mac pull progress for analysis and push private packs / plan overrides without a backend.
import type { Plan, Unit } from './types'
import { APP_VERSION, audioEntries, exportData, importPack, removePack, setPlanOverride, srs, events, plan } from './db/store'
import { packs } from './content'
import { audioState } from './audio/player'
import { getAllKeys, putMany } from './db/idb'

declare global {
  interface Window {
    pauza: Record<string, unknown>
  }
}

export function installBridge() {
  window.pauza = {
    version: APP_VERSION,
    exportData,
    async importPack(unit: Unit, audio?: Record<string, string>) {
      const r = await importPack(unit, audio)
      for (const key of Object.keys(audio ?? {})) audioState.local.add(key)
      return r
    },
    /** add device-local audio clips in batches: { key: base64 m4a } */
    async putAudio(map: Record<string, string>) {
      const entries = audioEntries(map)
      await putMany('audio', entries, true)
      for (const [key] of entries) audioState.local.add(key)
      return { ok: true, added: entries.length, local: audioState.local.size }
    },
    async missingAudio(keys: string[]) {
      const saved = new Set(await getAllKeys('audio'))
      return keys.filter((key) => !saved.has(key))
    },
    removePack,
    listPacks: () => packs.value.map((p) => ({ id: p.id, title: p.title, phrases: p.phrases.length, interview: p.interview.length })),
    setPlanOverride: (p: Partial<Plan> | null) => setPlanOverride(p),
    plan: () => plan.value,
    summary: () => ({
      version: APP_VERSION,
      srs: srs.size,
      events: events.length,
      packs: packs.value.map((p) => p.id),
      audioAvailable: audioState.available.size,
      audioLocal: audioState.local.size,
    }),
  }
}
