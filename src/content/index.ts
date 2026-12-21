import { shallowRef } from 'vue'
import type { Course, Item, Plan, Unit } from '../types'
import courseJson from '../../content/course.json'
import planJson from '../../content/plan.json'

const unitModules = import.meta.glob('../../content/units/u*.json', { eager: true, import: 'default' }) as Record<string, Unit>

export const course = courseJson as Course
export const basePlan = planJson as Plan

export const courseUnits: Unit[] = Object.values(unitModules).sort((a, b) => a.order - b.order)

/** Personal/remedial packs installed on this device (stored in IndexedDB, never deployed). */
export const packs = shallowRef<Unit[]>([])
export const items = shallowRef<Map<string, Item>>(new Map())
/** Unit id -> items in introduction order */
export const unitItems = shallowRef<Map<string, Item[]>>(new Map())

export function allUnits(): Unit[] {
  return [...packs.value, ...courseUnits]
}

export function unitById(id: string): Unit | undefined {
  return allUnits().find((u) => u.id === id)
}

/** Insert `extra` items at fractional positions of `base`. */
function insertAt(base: Item[], extra: { item: Item; at: number }[]): Item[] {
  const out = [...base]
  extra
    .sort((a, b) => b.at - a.at)
    .forEach(({ item, at }) => out.splice(Math.min(out.length, Math.round(base.length * at)), 0, item))
  return out
}

export function buildUnitItems(u: Unit): Item[] {
  const mk = (partial: Omit<Item, 'seq' | 'unitId'>): Item => ({ ...partial, unitId: u.id, seq: 0 })
  const P = u.phrases.map((phrase) => mk({ id: phrase.id, kind: 'phrase', phrase }))
  const V = u.vocab.map((vocab) => mk({ id: vocab.id, kind: 'vocab', vocab }))
  const G = (u.grammar?.exercises || []).map((exercise) => mk({ id: exercise.id, kind: 'grammar', exercise, grammar: u.grammar }))

  const base: Item[] = []
  let p = 0
  let v = 0
  let g = 0
  base.push(...P.slice(0, 4))
  p = 4
  if (u.grammar) base.push(mk({ id: u.grammar.id, kind: 'grammarIntro', grammar: u.grammar }))
  while (p < P.length || v < V.length || g < G.length) {
    if (p < P.length) base.push(P[p++])
    if (p < P.length) base.push(P[p++])
    if (v < V.length) base.push(V[v++])
    if (g < G.length) base.push(G[g++])
  }

  const extra: { item: Item; at: number }[] = []
  u.dialogues.forEach((dialogue, i) => extra.push({ item: mk({ id: dialogue.id, kind: 'dialogue', dialogue }), at: i === 0 ? 0.45 : 0.8 }))
  const n = u.interview.length
  u.interview.forEach((interview, i) =>
    extra.push({ item: mk({ id: interview.id, kind: 'interview', interview }), at: u.id === 'me' ? (i + 1) / (n + 1) : 0.5 + (0.5 * (i + 1)) / (n + 1) }),
  )
  return insertAt(base, extra).map((it, i) => ({ ...it, seq: i }))
}

export function rebuildIndex(plan: Plan) {
  const map = new Map<string, Item>()
  const byUnit = new Map<string, Item[]>()
  const suspended = new Set(plan.suspend || [])
  for (const u of allUnits()) {
    const list = buildUnitItems(u).filter((it) => !suspended.has(it.id))
    byUnit.set(u.id, list)
    for (const it of list) map.set(it.id, it)
  }
  items.value = map
  unitItems.value = byUnit
}

/** Course units in the order defined by the plan (packs excluded). */
export function orderedCourseUnits(plan: Plan): Unit[] {
  if (!plan.unitOrder?.length) return courseUnits
  const rank = new Map(plan.unitOrder.map((id, i) => [id, i]))
  return [...courseUnits].sort((a, b) => (rank.get(a.id) ?? 999 + a.order) - (rank.get(b.id) ?? 999 + b.order))
}
