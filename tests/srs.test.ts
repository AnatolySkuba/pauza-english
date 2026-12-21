import { describe, expect, it } from 'vitest'
import { DAY, MIN, newState, review, isMature } from '../src/engine/srs'

const T0 = Date.UTC(2027, 0, 1)

describe('srs', () => {
  it('walks a phrase through learning steps to review', () => {
    let s = newState('u01.p01', 'phrase', T0)
    expect(s.phase).toBe('learning')
    expect(s.due).toBe(T0 + MIN)
    s = review(s, 'phrase', 2, T0 + MIN)
    expect(s.step).toBe(1)
    s = review(s, 'phrase', 2, s.due)
    s = review(s, 'phrase', 2, s.due)
    expect(s.phase).toBe('review')
    expect(s.ivl).toBeCloseTo(1.5)
  })

  it('grows intervals on good answers and resets on lapses', () => {
    let s = { ...newState('x', 'phrase', T0), phase: 'review' as const, ivl: 4, due: T0 + 4 * DAY }
    s = review(s, 'phrase', 2, s.due)
    expect(s.ivl).toBeCloseTo(10, 0)
    const lapsed = review(s, 'phrase', 0, s.due)
    expect(lapsed.lapses).toBe(1)
    expect(lapsed.phase).toBe('learning')
    expect(lapsed.ease).toBeCloseTo(2.3)
    expect(lapsed.ivl).toBeCloseTo(s.ivl * 0.5, 5)
  })

  it('early (practice) reviews do not grow the interval', () => {
    const s = { ...newState('x', 'phrase', T0), phase: 'review' as const, ivl: 10, due: T0 + 10 * DAY }
    const r = review(s, 'phrase', 3, T0 + DAY)
    expect(r.ivl).toBe(10)
    expect(r.due).toBe(s.due)
  })

  it('maturity threshold is 21 days', () => {
    expect(isMature({ ...newState('x', 'phrase', T0), phase: 'review', ivl: 21 })).toBe(true)
    expect(isMature({ ...newState('x', 'phrase', T0), phase: 'review', ivl: 20 })).toBe(false)
  })
})
