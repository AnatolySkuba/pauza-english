import { afterEach, expect, it, vi } from 'vitest'
import { dailyActivity, missedWords, weakItems } from '../shared/stats.js'
import { normWords } from '../shared/text.js'

const files = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }))
vi.mock('node:fs', () => ({
  existsSync: () => true, mkdirSync: vi.fn(), readdirSync: () => ['u01.json'],
  readFileSync: files.read, writeFileSync: files.write,
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
  files.read.mockReset()
  files.write.mockReset()
})

it('counts explicit introductions only and uses the actual speech target', () => {
  const events = ['intro', 'grammar_intro', 'grammar_choice', 'intro'].map((ex) => ({ ex, type: 'answer', t: 123 }))
  expect(dailyActivity(events)[0]).toMatchObject({ newItems: 2, answers: 0 })
  const shadow = { type: 'answer', ex: 'shadow', item: 'u01.v01', heard: 'a new', extra: { target: 'a new feature' } }
  expect(missedWords([shadow], () => 'ignored', normWords)).toEqual([['feature', 1]])
  expect(weakItems([], new Map())).toEqual([])
})

it.each([0, 2, 12])('preserves suspensions and never increases a low-retention limit of %i', async (limit) => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const ids = ['u01.p01', 'u01.p02', 'u01.g', 'removed.p01']
  const data = {
    settings: { newPerDay: limit }, plan: { newPerDay: limit, suspend: ['u01.p02'] }, packs: [],
    srs: ids.map((id) => ({ id, phase: 'review', ivl: 4, due: 0 })),
    events: Array.from({ length: 20 }, (_, i) => ({
      type: 'answer', t: Date.now(), item: ids[i % ids.length], grade: 0, ex: 'shadow', heard: 'test',
      score: 0, extra: { phase: 'review', due: true, ivl: 4, target: 'sample test' },
    })),
  }
  const unit = { id: 'u01', phrases: ids.slice(0, 2).map((id) => ({ id, en: 'test' })), vocab: [], interview: [], dialogues: [] }
  files.read.mockReturnValueOnce(JSON.stringify(data)).mockReturnValueOnce(JSON.stringify(unit))
  await import('../tools/analyze.mjs')
  const summary = JSON.parse(files.write.mock.calls.find(([file]) => file.endsWith('.json'))![1])
  expect(summary.totals.due).toBe(1)
  expect(summary.suggestedPlan).toMatchObject({ focus: ['u01.p01'], suspend: ['u01.p02'] })
  expect(summary.suggestedPlan.newPerDay).toBeLessThanOrEqual(limit)
  expect(summary.missedWords).toEqual([['sample', 20]])
  expect(files.write.mock.calls[0][1]).toContain('«sample test»')
})
