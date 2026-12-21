import { reactive, shallowReactive, watch, computed } from 'vue'
import type { ExType, Grade, Item, LogEvent, Mode, Plan, Settings, SrsState, Unit } from '../types'
import { basePlan, buildIndex, course, normalizePack, packs, publishIndex } from '../content'
import { newState, review } from '../engine/srs'
import { del, request, transaction, type StoreName, type Stores } from './idb'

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
  /** an unfinished session saved on visibility change, recovered after 15 minutes of inactivity */
  openSession?: { sid: string; mode: Mode; start: number; dur: number; n: number; updated?: number }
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

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const snapshotStores: StoreName[] = ['kv', 'srs', 'packs', 'events']
const endKey = (sid: string) => ['session_end', sid]

function validPacks(rows: Unit[]) {
  const valid: Unit[] = []
  for (const row of rows) {
    try {
      valid.push(normalizePack(row))
    } catch (error) {
      // Keep the original record for repair or removePack(id), but never index it.
      console.warn('Skipping invalid stored pack', row?.id, error)
    }
  }
  return valid.sort((a, b) => a.order - b.order)
}

async function readSnapshot(store: Stores) {
  const kv = store('kv')
  const [settings, override, meta, states, packRows, history] = await Promise.all([
    request<Settings | undefined>(kv.get('settings')),
    request<Partial<Plan> | undefined>(kv.get('planOverride')),
    request<Meta | undefined>(kv.get('meta')),
    request<SrsState[]>(store('srs').getAll()),
    request<Unit[]>(store('packs').getAll()),
    request<LogEvent[]>(store('events').getAll()),
  ])
  return {
    settings: { ...DEFAULT_SETTINGS, ...settings },
    override: override ?? null,
    meta: meta ?? { newDay: '', newCount: 0, installedAt: Date.now() } as Meta,
    states, packRows, history,
  }
}

function applyPacing(kv: IDBObjectStore, p: Plan, settings: Settings, meta: Meta) {
  if (meta.appliedPlan === p.updated) return
  settings.newPerDay = p.newPerDay
  settings.sessionMinutes = p.sessionMinutes
  meta.appliedPlan = p.updated
  kv.put(settings, 'settings')
  kv.put(meta, 'meta')
}

async function append(store: Stores, event: LogEvent) {
  const id = await request(store('events').add(event)) as number
  return { ...event, id }
}

// The marker and event are committed together. Concurrent tabs serialize on kv + events.
async function finish(store: Stores, event: LogEvent, meta: Meta) {
  const kv = store('kv')
  const sid = event.sid!
  if (meta.openSession?.sid === sid) {
    delete meta.openSession
    kv.put(meta, 'meta')
  }
  if (await request(kv.get(endKey(sid)))) return
  kv.put(true, endKey(sid))
  return append(store, event)
}

let stopSettingsWatch: (() => void) | undefined
let applyingPlan = false
let checkpointSid: string | undefined

const LOCK_PREFIX = 'pauza-session-'

/**
 * A running session holds a Web Lock; on the next start an unfinished checkpoint whose lock is not
 * held belongs to a killed page and is finalized at once (without locks: after 15 idle minutes).
 */
export function holdSessionLock(sid: string): () => void {
  let release = () => {}
  const locks = (navigator as Navigator & { locks?: LockManager }).locks
  if (!locks?.request) return release
  locks.request(LOCK_PREFIX + sid, () => new Promise<void>((resolve) => (release = resolve))).catch(() => {})
  return () => release()
}

async function heldSessionLocks(): Promise<Set<string> | null> {
  try {
    const locks = (navigator as Navigator & { locks?: LockManager }).locks
    if (!locks?.query) return null
    const q = await locks.query()
    return new Set((q.held || []).map((l) => String(l.name)))
  } catch {
    return null
  }
}

export async function initStore() {
  const held = await heldSessionLocks()
  const snapshot = await transaction(snapshotStores, 'readwrite', async (store) => {
    const data = await readSnapshot(store)
    const { meta, history, settings, override } = data
    const kv = store('kv')
    applyPacing(kv, { ...basePlan, ...override }, settings, meta)
    // Backfill existing session IDs once, without an upgrade blocked by older open tabs.
    if (!(await request(kv.get('endMarkersReady')))) {
      for (const e of history) if (e.type === 'session_end' && e.sid) kv.put(true, endKey(e.sid))
      kv.put(true, 'endMarkersReady')
    }
    const open = meta.openSession
    if (open) {
      const last = open.updated ?? open.start + open.dur
      const dead = held ? !held.has(LOCK_PREFIX + open.sid) : Date.now() - last > 15 * 60_000
      if (dead) {
        const event = await finish(store, {
          t: last, type: 'session_end', sid: open.sid, mode: open.mode, dur: open.dur, n: open.n, extra: { recovered: true },
        }, meta)
        if (event) history.push(event)
      }
    }
    return data
  })
  stopSettingsWatch?.()
  state.settings = snapshot.settings
  state.planOverride = snapshot.override
  state.meta = snapshot.meta
  checkpointSid = state.meta.openSession?.sid
  srs.clear()
  for (const s of snapshot.states) srs.set(s.id, s)
  events.length = 0
  for (const event of snapshot.history) events.push(event)
  publishIndex(buildIndex(plan.value, validPacks(snapshot.packRows)))

  try {
    state.persisted = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false
  } catch {
    state.persisted = false
  }

  stopSettingsWatch = watch(
    () => ({ ...state.settings }),
    (settings, previous) => {
      if (applyingPlan) return
      // Merge only changed fields. A stale tab changing audio speed must not undo a new plan.
      const patch = Object.fromEntries(Object.entries(settings).filter(([key, v]) => previous[key as keyof Settings] !== v))
      return transaction(['kv'], 'readwrite', async (store) => {
        const kv = store('kv')
        const current = await request(kv.get('settings'))
        kv.put({ ...DEFAULT_SETTINGS, ...current, ...patch }, 'settings')
      })
    },
    { flush: 'sync' },
  )
  state.ready = true
}

async function readMeta(store: Stores): Promise<Meta> {
  return (await request(store('kv').get('meta'))) ?? plain(state.meta)
}

/** Save only the caller's checkpoint, preserving newer counts and plan changes from other tabs. */
export async function saveMeta() {
  const open = state.meta.openSession && plain(state.meta.openSession)
  const previousSid = checkpointSid
  checkpointSid = open?.sid
  await transaction(['kv'], 'readwrite', async (store) => {
    const meta = await readMeta(store)
    if (open) {
      if (await request(store('kv').get(endKey(open.sid)))) return
      meta.openSession = open
    } else {
      if (!previousSid || meta.openSession?.sid !== previousSid) return
      delete meta.openSession
    }
    store('kv').put(meta, 'meta')
  })
}

export async function logEvent(ev: LogEvent) {
  const event = plain(ev)
  const saved = await transaction(['events', 'kv'], 'readwrite', async (store) => {
    if (event.type === 'session_end' && event.sid) return finish(store, event, await readMeta(store))
    return append(store, event)
  })
  if (saved) events.push(saved)
  if (event.type === 'session_end' && event.sid && state.meta.openSession?.sid === event.sid) {
    delete state.meta.openSession
  }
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
  const bonusCount = await transaction(['kv'], 'readwrite', async (store) => {
    const meta = await readMeta(store)
    meta.bonusCount = (meta.bonusDay === today ? meta.bonusCount || 0 : 0) + n
    meta.bonusDay = today
    store('kv').put(meta, 'meta')
    return meta.bonusCount
  })
  Object.assign(state.meta, { bonusDay: today, bonusCount })
}

/** First exposure to an item: create its SRS state and count it once across tabs. */
export async function introduce(item: Item, mode: Mode, sid: string, ex: 'intro' | 'grammar_intro' = 'intro') {
  const now = Date.now()
  const { s, meta, event } = await transaction(['srs', 'kv', 'events'], 'readwrite', async (store) => {
    const existing = await request<SrsState | undefined>(store('srs').get(item.id))
    const meta = await readMeta(store)
    if (existing) return { s: existing, meta, event: undefined }
    const s = newState(item.id, item.kind, now)
    const today = dayKey(now)
    if (meta.newDay !== today) {
      meta.newDay = today
      meta.newCount = 0
    }
    if (item.kind !== 'grammarIntro') meta.newCount++
    store('srs').add(s)
    store('kv').put(meta, 'meta')
    const event = await append(store, { t: now, type: 'answer', sid, mode, item: item.id, ex })
    return { s, meta, event }
  })
  srs.set(item.id, s)
  Object.assign(state.meta, { newDay: meta.newDay, newCount: meta.newCount })
  if (event) events.push(event)
}

export async function grade(
  item: Item, g: Grade, mode: Mode, sid: string, ex: ExType,
  extra: Partial<LogEvent> = {}, opts: { practice?: boolean } = {},
) {
  const now = Date.now()
  const fields = plain(extra)
  const { next, event } = await transaction(['srs', 'events'], 'readwrite', async (store) => {
    const prev: SrsState = (await request(store('srs').get(item.id))) ?? newState(item.id, item.kind, now)
    const next = review(prev, item.kind, g, now, { practice: opts.practice })
    store('srs').put(next)
    const event = await append(store, {
      ...fields, t: now, type: 'answer', sid, mode, item: item.id, ex, grade: g,
      extra: {
        ...fields.extra, phase: prev.phase, ivl: Math.round(prev.ivl * 10) / 10, due: prev.due <= now + 90_000,
        ...(opts.practice ? { practice: true } : {}),
      },
    })
    return { next, event }
  })
  srs.set(item.id, next)
  events.push(event)
}

export function audioEntries(audio: Record<string, string>): [string, Blob][] {
  return Object.entries(audio).map(([key, b64]) => {
    const bin = atob(b64)
    if (!bin.length) throw new Error(`Empty audio clip: ${key}`)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return [key, new Blob([bytes], { type: 'audio/mp4' })]
  })
}

export async function importPack(raw: Unit, audio: Record<string, string> = {}) {
  const unit = normalizePack(plain(raw))
  const entries = audioEntries(audio)
  const { index, event } = await transaction(['packs', 'audio', 'events'], 'readwrite', async (store) => {
    const others = validPacks(await request(store('packs').getAll())).filter((p) => p.id !== unit.id)
    const index = buildIndex(plan.value, [...others, unit].sort((a, b) => a.order - b.order))
    store('packs').put(unit)
    for (const [key, blob] of entries) store('audio').put(blob, key)
    const event = await append(store, {
      t: Date.now(), type: 'pack',
      extra: { id: unit.id, items: unit.phrases.length + unit.vocab.length + unit.interview.length, audio: entries.length },
    })
    return { index, event }
  })
  publishIndex(index)
  events.push(event)
  return { ok: true, id: unit.id, audio: entries.length }
}

export async function removePack(id: string) {
  await del('packs', id)
  publishIndex(buildIndex(plan.value, packs.value.filter((p) => p.id !== id)))
  return { ok: true }
}

export async function setPlanOverride(p: Partial<Plan> | null) {
  const override = plain(p)
  const next = { ...basePlan, ...override }
  const { meta, settings, index } = await transaction(['kv', 'packs'], 'readwrite', async (store) => {
    const kv = store('kv')
    const meta = await readMeta(store)
    const settings: Settings = { ...DEFAULT_SETTINGS, ...await request(kv.get('settings')) }
    const index = buildIndex(next, validPacks(await request(store('packs').getAll())))
    kv.put(override, 'planOverride')
    applyPacing(kv, next, settings, meta)
    return { meta, settings, index }
  })
  state.planOverride = override
  state.meta.appliedPlan = meta.appliedPlan
  applyingPlan = true
  try {
    state.settings = settings
  } finally {
    applyingPlan = false
  }
  publishIndex(index)
  return { ok: true, plan: next }
}

export async function exportData() {
  const { settings, override, meta, states, packRows, history } = await transaction(snapshotStores, 'readonly', readSnapshot)
  return {
    app: 'pauza',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    settings,
    plan: { ...basePlan, ...override },
    meta,
    packs: validPacks(packRows).map((p) => ({ id: p.id, title: p.title, phrases: p.phrases.length, interview: p.interview.length })),
    srs: states,
    events: history,
  }
}

export async function resetProgress() {
  const meta = await transaction(['srs', 'events', 'kv'], 'readwrite', async (store) => {
    const { appliedPlan } = await readMeta(store)
    const clean: Meta = { newDay: '', newCount: 0, installedAt: Date.now(), appliedPlan }
    store('srs').clear()
    store('events').clear()
    store('kv').delete(IDBKeyRange.bound(['session_end'], ['session_end', []]))
    store('kv').put(clean, 'meta')
    return clean
  })
  srs.clear()
  events.length = 0
  checkpointSid = undefined
  state.meta = meta
}
