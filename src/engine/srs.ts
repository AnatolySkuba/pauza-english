import type { Grade, ItemKind, SrsState } from '../types'

export const MIN = 60_000
export const DAY = 86_400_000

/** Learning steps (minutes) before an item graduates to the review phase. */
const STEPS: Record<ItemKind, number[]> = {
  grammarIntro: [],
  phrase: [1, 20, 8 * 60],
  vocab: [1, 20, 8 * 60],
  grammar: [10, 12 * 60],
  dialogue: [],
  interview: [24 * 60],
}
const GRADUATE_IVL: Record<ItemKind, number> = {
  grammarIntro: 3650,
  phrase: 1.5,
  vocab: 1.5,
  grammar: 2,
  dialogue: 4,
  interview: 3,
}

export function newState(id: string, kind: ItemKind, now: number): SrsState {
  const steps = STEPS[kind]
  return {
    id,
    phase: steps.length ? 'learning' : 'review',
    step: 0,
    ease: 2.5,
    ivl: steps.length ? 0 : GRADUATE_IVL[kind],
    due: steps.length ? now + steps[0] * MIN : now + GRADUATE_IVL[kind] * DAY,
    reps: 0,
    lapses: 0,
    last: now,
    intro: now,
  }
}

function fuzz(days: number): number {
  if (days < 2.5) return days
  return days * (0.95 + Math.random() * 0.1)
}

/**
 * Apply a grade. 0 = again, 1 = hard, 2 = good, 3 = easy.
 * Practice reviews (item not due yet) never grow the interval; they only register lapses.
 */
export function review(prev: SrsState, kind: ItemKind, grade: Grade, now: number): SrsState {
  const s: SrsState = { ...prev, reps: prev.reps + 1, last: now }
  const steps = STEPS[kind]
  const early = now < prev.due - 5 * MIN && prev.phase === 'review'

  if (early) {
    if (grade === 0) {
      s.lapses++
      s.ease = Math.max(1.3, s.ease - 0.2)
      s.ivl = Math.max(1, s.ivl * 0.5)
      s.phase = steps.length ? 'learning' : 'review'
      s.step = Math.min(1, Math.max(0, steps.length - 1))
      s.due = steps.length ? now + steps[s.step] * MIN : now + s.ivl * DAY
    }
    return s
  }

  if (s.phase === 'learning') {
    if (grade === 0) {
      s.step = 0
      s.due = now + (steps[0] ?? 1) * MIN
    } else if (grade === 1) {
      s.due = now + (steps[s.step] ?? 1) * MIN * 1.5
    } else {
      s.step += grade === 3 ? 2 : 1
      if (s.step >= steps.length) {
        s.phase = 'review'
        s.ivl = Math.max(s.ivl, GRADUATE_IVL[kind]) * (grade === 3 ? 1.5 : 1)
        s.due = now + fuzz(s.ivl) * DAY
      } else s.due = now + steps[s.step] * MIN
    }
    return s
  }

  // review phase
  if (grade === 0) {
    s.lapses++
    s.ease = Math.max(1.3, s.ease - 0.2)
    s.ivl = Math.max(1, s.ivl * 0.5)
    if (steps.length) {
      s.phase = 'learning'
      s.step = Math.min(1, steps.length - 1)
      s.due = now + steps[s.step] * MIN
    } else s.due = now + s.ivl * DAY
    return s
  }
  const overdueDays = Math.max(0, (now - prev.due) / DAY)
  if (grade === 1) {
    s.ease = Math.max(1.3, s.ease - 0.15)
    s.ivl = Math.max(s.ivl + 1, s.ivl * 1.2)
  } else if (grade === 2) {
    s.ivl = Math.max(s.ivl + 1, (s.ivl + overdueDays / 2) * s.ease)
  } else {
    s.ease = s.ease + 0.15
    s.ivl = Math.max(s.ivl + 2, (s.ivl + overdueDays) * s.ease * 1.3)
  }
  s.ivl = Math.min(s.ivl, 365)
  s.due = now + fuzz(s.ivl) * DAY
  return s
}

export const isDue = (s: SrsState, now: number) => s.due <= now
/** "Mature" = remembered for at least three weeks. */
export const isMature = (s: SrsState) => s.phase === 'review' && s.ivl >= 21
