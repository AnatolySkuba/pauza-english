import type { ExType, Item, Mode, SrsState } from '../types'
import { items, orderedCourseUnits, packs, unitItems } from '../content'
import { plan, srs, newToday, newLimit } from '../db/store'
import { clozeWordIndex, tiles } from '../../shared/text.js'
import { DAY } from './srs'

export interface Step {
  item: Item
  ex: ExType
  /** first exposure (introduction card / first attempt) */
  isNew: boolean
  /** practice outside the schedule (nothing due, daily limit reached) */
  practice?: boolean
  prompt?: string
  options?: string[]
  answerIndex?: number
  /** tiles exercises */
  target?: string[]
  pool?: string[]
  /** cloze */
  clozeText?: string
}

const shuffle = <T>(a: T[]): T[] => {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)]

/** Items of the same kind to use as distractors: same unit first, then neighbours. */
function siblings(item: Item): Item[] {
  const same = (unitItems.value.get(item.unitId) || []).filter((x) => x.kind === item.kind && x.id !== item.id)
  if (same.length >= 3) return same
  const all = [...items.value.values()].filter((x) => x.kind === item.kind && x.id !== item.id)
  return [...same, ...all]
}

const enOf = (it: Item) => (it.kind === 'phrase' ? it.phrase!.en : it.vocab!.en)
const ukOf = (it: Item) => (it.kind === 'phrase' ? it.phrase!.uk : it.vocab!.uk)

function choice(correct: string, distractors: string[]) {
  const uniq = [...new Set(distractors.filter((d) => d && d !== correct))]
  const opts = shuffle([correct, ...shuffle(uniq).slice(0, 3)])
  return { options: opts, answerIndex: opts.indexOf(correct) }
}

function buildChoice(item: Item, ex: ExType): Step {
  const sib = siblings(item)
  if (ex === 'reverse') return { item, ex, isNew: false, prompt: ukOf(item), ...choice(enOf(item), sib.map(enOf)) }
  return { item, ex, isNew: false, prompt: enOf(item), ...choice(ukOf(item), sib.map(ukOf)) }
}

function buildTiles(item: Item, ex: ExType, reps: number): Step {
  const text = item.kind === 'grammar' && item.exercise?.type === 'order' ? item.exercise.answer : enOf(item)
  const target = tiles(text)
  let pool = [...target]
  if (reps >= 2 && item.kind === 'phrase') {
    const extra = shuffle(siblings(item).flatMap((s) => tiles(enOf(s)))).filter((w) => !target.some((t) => t.toLowerCase() === w.toLowerCase()))
    pool = pool.concat(extra.slice(0, Math.min(3, Math.ceil(target.length / 4))))
  }
  return { item, ex, isNew: false, target, pool: shuffle(pool) }
}

function buildCloze(item: Item): Step | null {
  const sentence = item.kind === 'vocab' ? item.vocab!.example : item.phrase!.en
  const words = tiles(sentence)
  let idx = -1
  if (item.kind === 'vocab') {
    const term = item.vocab!.en.toLowerCase().split(/\s+/)[0]
    idx = words.findIndex((w) => w.toLowerCase().replace(/[^a-z'-]/g, '').startsWith(term.replace(/[^a-z'-]/g, '')))
  }
  if (idx < 0) idx = clozeWordIndex(sentence)
  if (idx < 0) return null
  const answer = words[idx]
  const pool = siblings(item)
    .flatMap((s) => tiles(s.kind === 'vocab' ? s.vocab!.example : s.phrase!.en))
    .filter((w) => w.length >= 4 && w.toLowerCase() !== answer.toLowerCase() && Math.abs(w.length - answer.length) <= 4 && /^[a-z]/.test(w))
  const masked = words.map((w, i) => (i === idx ? '_____' : w)).join(' ')
  return { item, ex: 'cloze', isNew: false, clozeText: masked, ...choice(answer, pool) }
}

/** Choose an exercise type for an item given the mode and how well it is known. */
export function buildStep(item: Item, mode: Mode, s?: SrsState): Step {
  const reps = s?.reps ?? 0
  switch (item.kind) {
    case 'grammarIntro':
      return { item, ex: 'grammar_intro', isNew: true }
    case 'grammar':
      return item.exercise!.type === 'choice' ? { item, ex: 'grammar_choice', isNew: !s } : { ...buildTiles(item, 'grammar_order', reps), isNew: !s }
    case 'dialogue':
      return { item, ex: 'dialogue', isNew: !s }
    case 'interview':
      return { item, ex: mode === 'speak' ? 'interview_speak' : 'interview_read', isNew: !s }
    default:
      break
  }
  // phrase / vocab
  const r = Math.random()
  let ex: ExType
  if (mode === 'see') {
    if (reps === 0) ex = 'recognize'
    else if (item.kind === 'vocab') ex = r < 0.5 ? 'reverse' : 'cloze'
    else if (reps === 1) ex = 'recall_tiles'
    else ex = r < 0.55 ? 'recall_tiles' : r < 0.8 ? 'cloze' : 'reverse'
  } else if (mode === 'seehear') {
    if (reps === 0) ex = 'listen_choice'
    else if (item.kind === 'vocab') ex = r < 0.4 ? 'reverse' : r < 0.7 ? 'cloze' : 'listen_choice'
    else if (reps === 1) ex = 'listen_tiles'
    else ex = r < 0.4 ? 'listen_tiles' : r < 0.65 ? 'recall_tiles' : r < 0.85 ? 'cloze' : 'listen_choice'
  } else {
    // speak
    if (reps === 0) ex = 'shadow'
    else if (reps === 1) ex = r < 0.6 ? 'shadow' : 'speak_translate'
    else ex = r < 0.7 ? 'speak_translate' : 'shadow'
  }
  if (ex === 'recognize' || ex === 'reverse' || ex === 'listen_choice') return buildChoice(item, ex)
  if (ex === 'recall_tiles' || ex === 'listen_tiles') return buildTiles(item, ex, reps)
  if (ex === 'cloze') return buildCloze(item) || buildChoice(item, 'recognize')
  return { item, ex, isNew: false }
}

/** Which course/pack unit gives the next new item. */
function nextNewItem(skip: Set<string>): Item | null {
  const p = plan.value
  const firstNew = (unitId: string) => (unitItems.value.get(unitId) || []).find((it) => !srs.has(it.id) && !skip.has(it.id)) || null
  const packCandidates = packs.value.map((u) => firstNew(u.id)).filter(Boolean) as Item[]
  let courseCandidate: Item | null = null
  for (const u of orderedCourseUnits(p)) {
    courseCandidate = firstNew(u.id)
    if (courseCandidate) break
  }
  if (packCandidates.length && (Math.random() < p.personalShare || !courseCandidate)) return packCandidates[0]
  return courseCandidate
}

export class SessionPlanner {
  stepsDone = 0
  introduced = 0
  private recent: string[] = []
  private pending: { item: Item; notBefore: number }[] = []
  private seenThisSession = new Set<string>()

  private focusIds: Set<string>

  /** `focusIds`: items to practise first (e.g. "weak items" from the progress screen). */
  constructor(
    public mode: Mode,
    focusIds: string[] = [],
  ) {
    this.focusIds = new Set(focusIds)
  }

  private allowed(item: Item, remainingMs: number): boolean {
    if (item.kind === 'grammarIntro') return false
    if (item.kind === 'dialogue' && remainingMs < 45_000) return false
    if (item.kind === 'interview' && this.mode === 'speak' && remainingMs < 40_000) return false
    return !this.recent.includes(item.id)
  }

  /** Call when a step is finished. `introducedItem` = an item that was just introduced. */
  done(step: Step) {
    this.stepsDone++
    this.recent = [step.item.id, ...this.recent].slice(0, 3)
    this.seenThisSession.add(step.item.id)
    if (step.ex === 'intro') {
      this.introduced++
      this.pending.push({ item: step.item, notBefore: this.stepsDone + 2 })
    } else if (step.isNew && step.item.kind !== 'grammarIntro') this.introduced++
  }

  next(remainingMs: number): Step | null {
    const now = Date.now()
    // 1. first check of items introduced in this session
    const ready = this.pending.findIndex((p) => p.notBefore <= this.stepsDone && !this.recent.includes(p.item.id))
    if (ready >= 0) {
      const [{ item }] = this.pending.splice(ready, 1)
      return buildStep(item, this.mode, srs.get(item.id))
    }

    // 1b. explicitly requested items (weak-items practice)
    for (const id of this.focusIds) {
      const item = items.value.get(id)
      if (!item || this.seenThisSession.has(id) || !this.allowed(item, remainingMs)) continue
      this.focusIds.delete(id)
      return { ...buildStep(item, this.mode, srs.get(id)), practice: (srs.get(id)?.due ?? 0) > now }
    }

    // 2. due items (learning first, then most overdue reviews) + focus items from the plan
    const focus = new Set(plan.value.focus || [])
    const due: { item: Item; s: SrsState; prio: number }[] = []
    for (const [id, s] of srs) {
      const item = items.value.get(id)
      if (!item || !this.allowed(item, remainingMs)) continue
      const isFocus = focus.has(id) && now - s.last > DAY && !this.seenThisSession.has(id)
      if (s.due <= now || isFocus) {
        const prio = s.phase === 'learning' ? s.due - 1e13 : isFocus && s.due > now ? now : s.due
        due.push({ item, s, prio })
      }
    }
    if (due.length) {
      due.sort((a, b) => a.prio - b.prio)
      // a little variety among the top candidates
      const top = due.slice(0, Math.min(3, due.length))
      const chosen = top[0].s.phase === 'learning' ? top[0] : pick(top)
      return buildStep(chosen.item, this.mode, chosen.s)
    }

    // 3. new items within the daily limit (always allow the first one in a session)
    if (newToday() < newLimit() || this.stepsDone === 0) {
      const skip = new Set(this.pending.map((p) => p.item.id))
      let item = nextNewItem(skip)
      // skip activities that don't fit the remaining time
      if (item && (item.kind === 'dialogue' || item.kind === 'interview') && !this.allowed(item, remainingMs)) item = null
      if (item) {
        if (item.kind === 'phrase' || item.kind === 'vocab') return { item, ex: 'intro', isNew: true }
        return buildStep(item, this.mode, undefined)
      }
    }

    // 4. extra practice: weakest learned items (prefer ones not shown in this session)
    const pool = [...srs.values()]
      .map((s) => ({ s, item: items.value.get(s.id) }))
      .filter((x): x is { s: SrsState; item: Item } => !!x.item && (x.item.kind === 'phrase' || x.item.kind === 'vocab' || x.item.kind === 'grammar') && this.allowed(x.item, remainingMs))
    const fresh = pool.filter((x) => !this.seenThisSession.has(x.s.id))
    const learned = fresh.length ? fresh : pool.length >= 5 ? pool : []
    if (!learned.length) return null
    learned.sort((a, b) => b.s.lapses - a.s.lapses || a.s.ease - b.s.ease || a.s.last - b.s.last)
    const { item, s } = pick(learned.slice(0, 5))
    return { ...buildStep(item, this.mode, s), practice: true }
  }
}
