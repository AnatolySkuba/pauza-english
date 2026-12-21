// Progress statistics shared by the app (Progress screen) and tools/analyze.mjs.
// Inputs are the raw exported structures: events (LogEvent[]) and srs (SrsState[]).

export const DAY_MS = 86400000

/** Day key with a 4:00 rollover (same as the app). */
export function dayKey(ts) {
  return new Date(ts - 4 * 3600000).toLocaleDateString('sv')
}

/** 1 for good/easy, 0.5 for hard, 0 for again. */
export const gradeScore = (g) => (g >= 2 ? 1 : g === 1 ? 0.5 : 0)

export const MODES = ['speak', 'seehear', 'see', 'hear']

/** Per-day activity: minutes by mode, sessions, answers, accuracy. */
export function dailyActivity(events) {
  const days = new Map()
  const get = (k) => {
    if (!days.has(k)) days.set(k, { day: k, ms: 0, byMode: { speak: 0, seehear: 0, see: 0, hear: 0 }, sessions: 0, answers: 0, score: 0, newItems: 0 })
    return days.get(k)
  }
  for (const e of events) {
    const d = get(dayKey(e.t))
    if (e.type === 'session_end' && e.dur) {
      const ms = Math.min(e.dur, 60 * 60000)
      d.ms += ms
      if (e.mode) d.byMode[e.mode] = (d.byMode[e.mode] || 0) + ms
      d.sessions++
    } else if (e.type === 'answer') {
      if (e.ex === 'intro') d.newItems++
      if (e.ex === 'intro' || e.grade === undefined) continue
      d.answers++
      d.score += gradeScore(e.grade)
    }
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1))
}

/** Consecutive days (ending today or yesterday) with at least `minMinutes` of practice. */
export function streak(daily, now = Date.now(), minMinutes = 2) {
  const active = new Set(daily.filter((d) => d.ms >= minMinutes * 60000).map((d) => d.day))
  let n = 0
  let t = now
  if (!active.has(dayKey(t))) t -= DAY_MS
  while (active.has(dayKey(t))) {
    n++
    t -= DAY_MS
  }
  return n
}

/** Accuracy per exercise type within [from, to). */
export function accuracyByExercise(events, from = 0, to = Infinity) {
  const out = {}
  for (const e of events) {
    if (e.type !== 'answer' || e.grade === undefined || e.t < from || e.t >= to) continue
    const r = (out[e.ex] ||= { n: 0, score: 0, avgMs: 0, speech: 0, speechN: 0 })
    r.n++
    r.score += gradeScore(e.grade)
    if (e.ms) r.avgMs += e.ms
    if (typeof e.score === 'number' && (e.ex === 'shadow' || e.ex === 'speak_translate')) {
      r.speech += e.score
      r.speechN++
    }
  }
  for (const r of Object.values(out)) {
    r.accuracy = r.n ? r.score / r.n : 0
    r.avgMs = r.n ? Math.round(r.avgMs / r.n) : 0
    r.speechAvg = r.speechN ? r.speech / r.speechN : null
  }
  return out
}

/** Per-item history: attempts, failures, recent accuracy, last heard transcripts. */
export function itemHistory(events) {
  const m = new Map()
  for (const e of events) {
    if (e.type !== 'answer' || !e.item || e.grade === undefined) continue
    const h = m.get(e.item) || { id: e.item, n: 0, fails: 0, score: 0, recent: [], last: 0, heard: [] }
    h.n++
    if (e.grade === 0) h.fails++
    h.score += gradeScore(e.grade)
    h.recent = [...h.recent, gradeScore(e.grade)].slice(-5)
    h.last = e.t
    if (e.heard) h.heard = [...h.heard, { heard: e.heard, score: e.score }].slice(-3)
    m.set(e.item, h)
  }
  for (const h of m.values()) {
    h.accuracy = h.n ? h.score / h.n : 0
    h.recentAccuracy = h.recent.length ? h.recent.reduce((a, b) => a + b, 0) / h.recent.length : 0
  }
  return m
}

/**
 * Items that need attention: repeated failures or low recent accuracy.
 * srsById: Map<id, SrsState>
 */
export function weakItems(events, srsById, limit = 15) {
  const hist = itemHistory(events)
  const list = []
  for (const h of hist.values()) {
    const s = srsById.get(h.id)
    if (!s || h.id.endsWith('.g')) continue
    const lapses = s.lapses ?? 0
    if (h.n >= 2 && (lapses >= 2 || h.recentAccuracy < 0.6 || h.fails >= 3)) list.push({ ...h, lapses, ease: s?.ease ?? 2.5 })
  }
  return list.sort((a, b) => b.lapses - a.lapses || a.recentAccuracy - b.recentAccuracy || b.fails - a.fails).slice(0, limit)
}

/** SRS overview. unitOf: (id) => unitId */
export function srsSummary(srsList, unitOf, now = Date.now()) {
  const total = { learning: 0, review: 0, mature: 0, due: 0 }
  const units = {}
  for (const s of srsList) {
    const u = unitOf(s.id) || '?'
    const r = (units[u] ||= { introduced: 0, mature: 0, learning: 0, lapses: 0 })
    r.introduced++
    r.lapses += s.lapses || 0
    if (s.phase === 'learning') {
      total.learning++
      r.learning++
    } else {
      total.review++
      if (s.ivl >= 21) {
        total.mature++
        r.mature++
      }
    }
    if (s.due <= now) total.due++
  }
  return { total, units }
}

/** Words most often missed in speaking exercises (from recognized transcripts vs targets). */
export function missedWords(events, textOf, normWords, limit = 20) {
  const counts = new Map()
  for (const e of events) {
    if (e.type !== 'answer' || !e.heard || !e.item || (e.ex !== 'shadow' && e.ex !== 'speak_translate')) continue
    const target = e.extra?.target || textOf(e.item)
    if (!target) continue
    const heard = new Set(normWords(e.heard))
    for (const w of new Set(normWords(target))) if (w.length > 2 && !heard.has(w)) counts.set(w, (counts.get(w) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
}
