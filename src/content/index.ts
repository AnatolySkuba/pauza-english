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

/** Validate USB input before indexing or persisting it. Missing optional sections are empty. */
export function normalizePack(raw: Unit): Unit {
  if (!raw || typeof raw.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(raw.id) || /^u\d+$/.test(raw.id) || raw.id in Object.prototype) {
    throw new Error('Invalid or reserved pack id')
  }
  const u: Unit = {
    ...raw,
    order: raw.order ?? 0,
    title: raw.title ?? raw.id,
    titleUk: raw.titleUk ?? raw.title ?? raw.id,
    level: raw.level ?? 'B1',
    goalsUk: raw.goalsUk ?? [],
    vocab: raw.vocab ?? [],
    dialogues: raw.dialogues ?? [],
    interview: raw.interview ?? [],
    aiPractice: raw.aiPractice ?? [],
  }
  const ids = new Set<string>()
  const fail = (field: string): never => { throw new Error(`Invalid pack ${u.id}: ${field}`) }
  function id(value: string) {
    if (typeof value !== 'string' || !value.startsWith(u.id + '.') || !value.slice(u.id.length + 1).trim() || ids.has(value)) fail(`invalid or duplicate id ${value}`)
    ids.add(value)
  }
  function text(...values: string[]) {
    for (const v of values) if (typeof v !== 'string' || !v.trim()) fail('missing text')
  }
  function strings(values: string[]) {
    if (!Array.isArray(values)) fail('expected an array')
    for (const value of values) text(value)
  }
  function choice(options: string[], answer: number) {
    strings(options)
    if (options.length < 2 || !Number.isInteger(answer) || answer < 0 || answer >= options.length) fail('invalid choice')
  }
  if (![u.phrases, u.vocab, u.dialogues, u.interview, u.aiPractice].every(Array.isArray)) fail('invalid section')
  if (!Number.isFinite(u.order)) fail('order')
  text(u.title, u.titleUk, u.level)
  strings(u.goalsUk)
  for (const p of u.phrases) {
    id(p.id)
    text(p.en, p.uk)
    if (p.say !== undefined) text(p.say)
    if (p.alt !== undefined) strings(p.alt)
    if (p.tags !== undefined) strings(p.tags)
  }
  for (const v of u.vocab) {
    id(v.id)
    text(v.en, v.uk, v.example, v.exampleUk)
    if (v.say !== undefined) text(v.say)
  }
  if (u.grammar != null) {
    const g = u.grammar
    id(g.id)
    text(g.title, g.titleUk, g.explanationUk)
    if (!Array.isArray(g.examples) || !Array.isArray(g.exercises)) fail('grammar')
    for (const x of g.examples) text(x.en, x.uk)
    for (const x of g.exercises) {
      id(x.id)
      if (x.type === 'choice') {
        text(x.prompt, x.explanationUk)
        choice(x.options, x.answer)
      } else if (x.type === 'order') text(x.answer, x.uk)
      else fail('grammar exercise type')
    }
  }
  for (const d of u.dialogues) {
    id(d.id)
    text(d.title, d.contextUk, d.speakers.A, d.speakers.B)
    if (!Array.isArray(d.lines) || !d.lines.length || !Array.isArray(d.questions) || !d.questions.length) fail('empty dialogue')
    for (const l of d.lines) {
      text(l.en, l.uk)
      if (l.s !== 'A' && l.s !== 'B') fail('speaker')
      if (l.say !== undefined) text(l.say)
    }
    for (const q of d.questions) {
      id(q.id)
      text(q.q)
      choice(q.options, q.answer)
    }
  }
  for (const q of u.interview) {
    id(q.id)
    text(q.q, q.qUk, q.answer, q.tipsUk)
    strings(q.keyPhrases)
    if (q.followUps !== undefined) strings(q.followUps)
  }
  for (const a of u.aiPractice || []) {
    id(a.id)
    text(a.titleUk, a.prompt)
  }
  return u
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

export function buildIndex(plan: Plan, packList: Unit[]) {
  const map = new Map<string, Item>()
  const byUnit = new Map<string, Item[]>()
  const suspended = new Set(plan.suspend || [])
  for (const u of [...packList, ...courseUnits]) {
    const list = buildUnitItems(u).filter((it) => !suspended.has(it.id))
    byUnit.set(u.id, list)
    for (const it of list) {
      if (map.has(it.id)) throw new Error(`Duplicate item ${it.id}`)
      map.set(it.id, it)
    }
  }
  return { map, byUnit, packList }
}

export function publishIndex(index: ReturnType<typeof buildIndex>) {
  items.value = index.map
  unitItems.value = index.byUnit
  packs.value = index.packList
}

export function rebuildIndex(plan: Plan) {
  publishIndex(buildIndex(plan, packs.value))
}

/** Course units in the order defined by the plan (packs excluded). */
export function orderedCourseUnits(plan: Plan): Unit[] {
  if (!plan.unitOrder?.length) return courseUnits
  const rank = new Map(plan.unitOrder.map((id, i) => [id, i]))
  return [...courseUnits].sort((a, b) => (rank.get(a.id) ?? 999 + a.order) - (rank.get(b.id) ?? 999 + b.order))
}
