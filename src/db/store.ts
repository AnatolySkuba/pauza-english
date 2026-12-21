import { reactive, shallowReactive, watch, computed } from 'vue'
import type { ExType, Grade, Item, LogEvent, Mode, Plan, Settings, SrsState, Unit } from '../types'
import { basePlan, course, packs, rebuildIndex } from '../content'
import { newState, review } from '../engine/srs'
import * as db from './idb'

export const APP_VERSION = __APP_VERSION__

const DEFAULT_SETTINGS: Settings = {
  sessionMinutes: course.defaults.sessionMinutes,
  newPerDay: course.defaults.newPerDay,
  slowAudio: false,
  showTranslationInHear: true,
  hearMinutes: 5,
  autoplay: true,
}

/** Day key with a 4:00 rollover, so a late-evening session counts for the same day. */
export function dayKey(ts: number): string {
  return new Date(ts - 4 * 3600_000).toLocaleDateString('sv')
}

interface Meta {
  newDay: string
  newCount: number
  installedAt: number
  /** plan.updated value whose newPerDay/sessionMinutes were applied to settings */
  appliedPlan?: string
  /** extra new items the learner asked for today */
  bonusDay?: string
  bonusCount?: number
  /** an unfinished session saved on visibility change, closed on next start */
  openSession?: { sid: string; mode: Mode; start: number; dur: number; n: number }
}

export const state = reactive({
  ready: false,
  settings: { ...DEFAULT_SETTINGS } as Settings,
  planOverride: null as Partial<Plan> | null,
  meta: { newDay: '', newCount: 0, installedAt: Date.now() } as Meta,
  persisted: false as boolean,
})

/** SRS states by item id (shallow: replace values to trigger updates). */
export const srs = shallowReactive(new Map<string, SrsState>())
/** All events (kept in memory; a year of daily use is a few MB). */
export const events: LogEvent[] = reactive([])

export const plan = computed<Plan>(() => ({ ...basePlan, ...(state.planOverride || {}) }))

export async function initStore() {
  const [settings, planOverride, meta, srsAll, packList, evAll] = await Promise.all([
    db.kvGet<Settings>('settings'),
    db.kvGet<Partial<Plan>>('planOverride'),
    db.kvGet<Meta>('meta'),
    db.getAll<SrsState>('srs'),
    db.getAll<Unit>('packs'),
    db.getAll<LogEvent>('events'),
  ])
  if (settings) Object.assign(state.settings, settings)
  state.planOverride = planOverride || null
  if (meta) Object.assign(state.meta, meta)
  // a newly deployed (or pushed) plan re-applies its pacing; the learner can still change it in settings
  const p = plan.value
  if (state.meta.appliedPlan !== p.updated) {
    state.settings.newPerDay = p.newPerDay
    state.settings.sessionMinutes = p.sessionMinutes
    state.meta.appliedPlan = p.updated
  }
  await saveMeta()
  for (const s of srsAll) srs.set(s.id, s)
  events.push(...evAll)
  packs.value = packList.sort((a, b) => a.order - b.order)
  rebuildIndex(plan.value)

  // close a session that was interrupted (app killed while hidden)
  const open = state.meta.openSession
  if (open) {
    await logEvent({ t: open.start + open.dur, type: 'session_end', sid: open.sid, mode: open.mode, dur: open.dur, n: open.n, extra: { recovered: true } })
    state.meta.openSession = undefined
    await saveMeta()
  }

  try {
    state.persisted = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false
  } catch {
    state.persisted = false
  }

  watch(
    () => ({ ...state.settings }),
    (s) => db.kvSet('settings', s),
    { deep: true },
  )
  state.ready = true
}

export async function saveMeta() {
  await db.kvSet('meta', JSON.parse(JSON.stringify(state.meta)))
}

export async function logEvent(ev: LogEvent) {
  const id = (await db.put('events', ev)) as number
  events.push({ ...ev, id })
}

export function newToday(now = Date.now()): number {
  return state.meta.newDay === dayKey(now) ? state.meta.newCount : 0
}

export function newLimit(now = Date.now()): number {
  return state.settings.newPerDay + (state.meta.bonusDay === dayKey(now) ? state.meta.bonusCount || 0 : 0)
}

/** Learner asked for more new material today. */
export async function addBonusNew(n: number) {
  const today = dayKey(Date.now())
  state.meta.bonusCount = (state.meta.bonusDay === today ? state.meta.bonusCount || 0 : 0) + n
  state.meta.bonusDay = today
  await saveMeta()
}

/** First exposure to an item: create its SRS state. */
export async function introduce(item: Item, mode: Mode, sid: string, ex: ExType = 'intro') {
  const now = Date.now()
  if (srs.has(item.id)) return
  const s = newState(item.id, item.kind, now)
  srs.set(item.id, s)
  await db.put('srs', s)
  const today = dayKey(now)
  if (state.meta.newDay !== today) {
    state.meta.newDay = today
    state.meta.newCount = 0
  }
  if (item.kind !== 'grammarIntro') state.meta.newCount++
  await saveMeta()
  await logEvent({ t: now, type: 'answer', sid, mode, item: item.id, ex })
}

/** Record an answer and reschedule the item. */
export async function grade(item: Item, g: Grade, mode: Mode, sid: string, ex: ExType, extra: Partial<LogEvent> = {}) {
  const now = Date.now()
  const prev = srs.get(item.id) || newState(item.id, item.kind, now)
  const next = review(prev, item.kind, g, now)
  srs.set(item.id, next)
  await db.put('srs', next)
  // log the state *before* the answer: lets the analysis measure true retention on scheduled reviews
  const due = prev.due <= now + 5 * 60_000
  await logEvent({ t: now, type: 'answer', sid, mode, item: item.id, ex, grade: g, ...extra, extra: { ...(extra.extra || {}), phase: prev.phase, ivl: Math.round(prev.ivl * 10) / 10, due } })
}

// ---------- packs (personal / remedial content pushed from the Mac) ----------
export async function importPack(unit: Unit, audio: Record<string, string> = {}) {
  if (!unit?.id || !Array.isArray(unit.phrases)) throw new Error('invalid pack')
  if (/^u\d\d$/.test(unit.id)) throw new Error('pack id must not look like a course unit id')
  await db.put('packs', unit)
  const entries: [string, Blob][] = Object.entries(audio).map(([key, b64]) => {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return [key, new Blob([bytes], { type: 'audio/mp4' })]
  })
  if (entries.length) await db.putMany('audio', entries, true)
  packs.value = [...packs.value.filter((p) => p.id !== unit.id), unit].sort((a, b) => a.order - b.order)
  rebuildIndex(plan.value)
  await logEvent({ t: Date.now(), type: 'pack', extra: { id: unit.id, items: unit.phrases.length + unit.vocab.length + unit.interview.length, audio: entries.length } })
  return { ok: true, id: unit.id, audio: entries.length }
}

export async function removePack(id: string) {
  await db.del('packs', id)
  packs.value = packs.value.filter((p) => p.id !== id)
  rebuildIndex(plan.value)
  return { ok: true }
}

export async function setPlanOverride(p: Partial<Plan> | null) {
  state.planOverride = p ? JSON.parse(JSON.stringify(p)) : null
  await db.kvSet('planOverride', state.planOverride)
  const pl = plan.value
  if (state.meta.appliedPlan !== pl.updated) {
    state.settings.newPerDay = pl.newPerDay
    state.settings.sessionMinutes = pl.sessionMinutes
    state.meta.appliedPlan = pl.updated
    await saveMeta()
  }
  rebuildIndex(pl)
  return { ok: true, plan: pl }
}

export async function exportData() {
  return {
    app: 'pauza',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    settings: { ...state.settings },
    plan: plan.value,
    meta: JSON.parse(JSON.stringify(state.meta)),
    packs: packs.value.map((p) => ({ id: p.id, title: p.title, phrases: p.phrases.length, interview: p.interview.length })),
    srs: [...srs.values()],
    events: events.map((e) => ({ ...e })),
  }
}

export async function resetProgress() {
  await Promise.all([db.clearStore('srs'), db.clearStore('events')])
  srs.clear()
  events.splice(0, events.length)
  state.meta = { newDay: '', newCount: 0, installedAt: Date.now() }
  await saveMeta()
}
