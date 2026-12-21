import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import * as db from '../src/db/idb'
import {
  addBonusNew, events, exportData, grade, importPack, initStore, introduce, logEvent, newLimit,
  newToday, plan, removePack, resetProgress, saveMeta, setPlanOverride, srs, state,
} from '../src/db/store'
import { basePlan, items, packs } from '../src/content'
import { installBridge } from '../src/bridge'
import { audioState } from '../src/audio/player'
import type { Item, LogEvent, Unit } from '../src/types'

const item: Item = { id: 'u01.p01', kind: 'phrase', seq: 0, unitId: 'u01' }
const pack = { id: 'demo', title: 'Demo', phrases: [{ id: 'demo.p01', en: 'Hi', uk: 'Привіт' }] } as Unit
const end: LogEvent = { type: 'session_end', mode: 'see', t: 200, dur: 100, sid: 'one' }
const open = { sid: 'one', mode: 'see' as const, start: 100, dur: 100, n: 1 }

beforeEach(async () => {
  for (const store of ['kv', 'srs', 'events', 'packs', 'audio'] as const) await db.clearStore(store)
  await initStore()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('committed storage', () => {
  it('rejects on abort even after successful requests, and rolls back a synchronous clone failure', async () => {
    await expect(db.transaction(['kv'], 'readwrite', async (store) => {
      const kv = store('kv')
      await db.request(kv.put(42, 'answer'))
      kv.transaction.abort()
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(await db.kvGet('answer')).toBeUndefined()
    await expect(db.putMany('audio', [['a', 1], ['b', () => 0]], true)).rejects.toMatchObject({ name: 'DataCloneError' })
    expect(await db.getAllKeys('audio')).toEqual([])
  })

  it('keeps memory, counters and SRS unchanged when event insertion fails', async () => {
    const fail = () => { throw new Error('disk full') }
    const native = IDBObjectStore.prototype.add
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value: unknown) {
      if (this.name === 'events') return fail()
      return native.call(this, value)
    })
    await expect(introduce(item, 'see', 'one')).rejects.toThrow('disk full')
    expect(newToday()).toBe(0)
    expect(srs.size).toBe(0)
    expect(events).toHaveLength(0)
    expect(await exportData()).toMatchObject({ srs: [], events: [], meta: { newCount: 0 } })
    vi.restoreAllMocks()
    await introduce(item, 'see', 'one')
    const previous = srs.get(item.id)
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(fail)
    await expect(grade(item, 2, 'see', 'one', 'recognize')).rejects.toThrow('disk full')
    expect(srs.get(item.id)).toBe(previous)
    expect((await exportData()).srs).toEqual([previous])
    expect(events).toHaveLength(1)
  })

  it('serializes overlapping tabs, preserves pre-grade state and publishes practice metadata', async () => {
    await Promise.all([introduce(item, 'see', 'one'), introduce(item, 'see', 'two')])
    await introduce({ ...item, id: 'u01.g', kind: 'grammarIntro' }, 'see', 'two', 'grammar_intro')
    expect(newToday()).toBe(1)
    expect(events.map(e => e.ex)).toEqual(['intro', 'grammar_intro'])
    await Promise.all([addBonusNew(5), addBonusNew(3)])
    expect(newLimit()).toBe(state.settings.newPerDay + 8)
    const previous = srs.get(item.id)!
    await Promise.all(['one', 'two'].map((sid) => grade(item, 2, 'see', sid, 'recognize',
      { extra: reactive({ target: 'sample' }) }, { practice: true })))
    expect(srs.get(item.id)).toMatchObject({ reps: 2, due: previous.due, step: 0 })
    expect(events.at(-1)?.extra).toMatchObject({ phase: 'learning', ivl: 0, due: true, practice: true, target: 'sample' })
    expect((await exportData()).events).toHaveLength(4)
  })

  it('reads export from committed storage, including changes made outside this tab', async () => {
    await db.put('events', { type: 'note', t: 42 })
    await db.kvSet('settings', { newPerDay: 0 })
    state.settings.slowAudio = true
    expect(events).toHaveLength(0)
    expect(await exportData()).toMatchObject({ events: [{ t: 42 }], settings: { newPerDay: 0, slowAudio: true } })
  })

  it('stores a plain override with settings and appliedPlan and reapplies a new deployment only once', async () => {
    await setPlanOverride(reactive({ updated: 'local', newPerDay: 0, sessionMinutes: 5, suspend: [item.id] }))
    expect(items.value.has(item.id)).toBe(false)
    await initStore()
    expect(state.settings.newPerDay).toBe(0)
    expect(plan.value.updated).toBe('local')
    await db.kvSet('planOverride', null)
    await initStore()
    await initStore()
    expect(state.settings.newPerDay).toBe(basePlan.newPerDay)
    expect(state.meta.appliedPlan).toBe(basePlan.updated)
    state.settings.newPerDay = 1
    await initStore()
    expect(state.settings.newPerDay).toBe(1)
  })
})

describe('session recovery', () => {
  it('waits strictly longer than 15 minutes, then finalizes once against concurrent close and late checkpoints', async () => {
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    state.meta.openSession = { ...open, updated: now - 900000 }
    await saveMeta()
    await initStore()
    expect(events).toHaveLength(0)
    clock.mockReturnValue(now + 1)
    await initStore()
    expect(events[0]).toMatchObject({ ...end, t: now - 900000, extra: { recovered: true } })
    await Promise.all([logEvent(end), logEvent(end)])
    state.meta.openSession = open
    await saveMeta()
    const data = await exportData()
    expect(data.events).toHaveLength(1)
    expect(data.meta.openSession).toBeUndefined()
    await resetProgress()
    await Promise.all([logEvent(end), logEvent(end)])
    expect((await exportData()).events).toHaveLength(1)
  })

  it('handles legacy checkpoints and pre-existing ends without adding a duplicate', async () => {
    await db.del('kv', 'endMarkersReady')
    await db.put('events', end)
    state.meta.openSession = open
    await saveMeta()
    await initStore()
    expect(events).toHaveLength(1)
    expect(state.meta.openSession).toBeUndefined()
    state.meta.openSession = { ...open, sid: 'two' }
    await saveMeta()
    await initStore()
    expect(events.at(-1)).toMatchObject({ sid: 'two', t: 200, extra: { recovered: true } })
  })
})

describe('device packs', () => {
  it('normalizes missing arrays, rejects collisions and broken sections before replacing a good pack', async () => {
    await importPack(pack)
    expect(packs.value[0]).toMatchObject({ vocab: [], dialogues: [], interview: [] })
    for (const phrases of [[{ ...pack.phrases[0], id: item.id }], [...pack.phrases, ...pack.phrases]]) {
      await expect(importPack({ ...pack, phrases })).rejects.toThrow(/id/)
    }
    await expect(importPack({ ...pack, interview: [{}] } as Unit)).rejects.toThrow()
    expect(items.value.get('demo.p01')?.phrase?.en).toBe('Hi')
    expect(await db.get('packs', 'demo')).toMatchObject({ phrases: pack.phrases })
    expect(events).toHaveLength(1)
  })

  it('quarantines a malformed stored pack without blocking boot, export or removal', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await db.put('packs', { id: 'broken', phrases: [null] })
    await initStore()
    expect(state.ready).toBe(true)
    expect(items.value.has(item.id)).toBe(true)
    expect((await exportData()).packs).toEqual([])
    await removePack('broken')
    expect(await db.getAll('packs')).toEqual([])
  })

  it('updates committed local keys without requesting the network', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('window', {})
    installBridge()
    const bridge = window.pauza as Record<string, (...args: unknown[]) => Promise<unknown>>
    await bridge.putAudio({ a: 'YQ==' })
    expect(audioState.local.has('a')).toBe(true)
    expect(await bridge.missingAudio(['a', 'b'])).toEqual(['b'])
    await bridge.importPack(pack, { b: 'Yg==' })
    expect(await bridge.missingAudio(['a', 'b'])).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })
})
