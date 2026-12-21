#!/usr/bin/env node
// Analyze a progress export and write a report + machine-readable summary with suggested adjustments.
// Usage: npm run analyze [-- data/progress-....json]   (default: data/latest.json)
// Output: reports/report-YYYY-MM-DD.md, reports/summary-YYYY-MM-DD.json (+ reports/latest.md)
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { accuracyByExercise, dailyActivity, dayKey, DAY_MS, gradeScore, missedWords, srsSummary, streak, weakItems } from '../shared/stats.js'
import { normWords } from '../shared/text.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const file = resolve(process.argv[2] || join(ROOT, 'data/latest.json'))
if (!existsSync(file)) {
  console.error(`No progress file: ${file}\nRun: npm run device:pull  (phone connected by USB)`)
  process.exit(1)
}
const data = JSON.parse(readFileSync(file, 'utf8'))
const events = data.events || []
const plan = data.plan || {}
const suspended = new Set(plan.suspend || [])
const now = Date.now()

// ---------- content index ----------
const units = readdirSync(join(ROOT, 'content/units'))
  .filter((f) => /^u\d\d\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(ROOT, 'content/units', f), 'utf8')))
const personalPath = join(ROOT, 'private/personal-pack.json')
if ((!data.packs || data.packs.some((p) => p.id === 'me')) && existsSync(personalPath)) units.unshift(JSON.parse(readFileSync(personalPath, 'utf8')))
const info = new Map()
for (const u of units) {
  for (const p of u.phrases) info.set(p.id, { unit: u.id, kind: 'phrase', text: p.en, uk: p.uk })
  for (const v of u.vocab) info.set(v.id, { unit: u.id, kind: 'vocab', text: v.en, uk: v.uk })
  for (const x of u.grammar?.exercises || []) info.set(x.id, { unit: u.id, kind: 'grammar', text: x.type === 'choice' ? x.prompt : x.answer, uk: x.uk || '' })
  for (const d of u.dialogues) info.set(d.id, { unit: u.id, kind: 'dialogue', text: d.title })
  for (const q of u.interview) info.set(q.id, { unit: u.id, kind: 'interview', text: q.q })
}
const unitOf = (id) => info.get(id)?.unit ?? id.split('.')[0]
const textOf = (id) => info.get(id)?.text
const active = (id) => info.has(id) && !id.endsWith('.g') && !suspended.has(id)
const srsList = (data.srs || []).filter((s) => active(s.id))
const srsById = new Map(srsList.map((s) => [s.id, s]))
const totals = Object.fromEntries(units.map((u) => [u.id, 0]))
for (const [id, item] of info) if (active(id)) totals[item.unit]++

// ---------- metrics ----------
const daily = dailyActivity(events)
const last14 = daily.filter((d) => d.day >= dayKey(now - 13 * DAY_MS))
const last7 = daily.filter((d) => d.day >= dayKey(now - 6 * DAY_MS))
const min = (ms) => Math.round(ms / 60000)
const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0)
const activeDays = daily.filter((d) => d.ms >= 60000)
const sessions = events.filter((e) => e.type === 'session_end')
const modeMs = { speak: 0, seehear: 0, see: 0, hear: 0 }
for (const d of daily) for (const m of Object.keys(modeMs)) modeMs[m] += d.byMode[m] || 0
const summary = srsSummary(srsList, unitOf, now)
const acc7 = accuracyByExercise(events, now - 7 * DAY_MS)
const accPrev = accuracyByExercise(events, now - 14 * DAY_MS, now - 7 * DAY_MS)
const accAll = accuracyByExercise(events)
const weak = weakItems(events, srsById, 25)
const missed = missedWords(events, textOf, normWords, 25)

// retention: answers on items already in the review phase (interval ≥ 1 day) — before the answer
const reviewAnswers = []
{
  const lastState = new Map()
  for (const e of events) {
    if (e.type !== 'answer' || !e.item) continue
    if (e.ex === 'intro' || e.ex === 'grammar_intro') {
      lastState.set(e.item, { t: e.t, n: 0 })
      continue
    }
    if (e.grade === undefined) continue
    const st = lastState.get(e.item) || { t: e.t, n: 0 }
    if (e.extra?.phase) {
      // logged by app >= 1.0: scheduled review of an item already in the review phase
      if (e.extra.phase === 'review' && e.extra.due && e.extra.ivl >= 1 && !e.extra.practice) reviewAnswers.push(e)
    } else if (st.n >= 2 && e.t - st.t > 0.5 * DAY_MS && !e.extra?.practice) reviewAnswers.push(e)
    lastState.set(e.item, { t: e.t, n: st.n + 1 })
  }
}
const retention = reviewAnswers.length ? sum(reviewAnswers, (e) => gradeScore(e.grade)) / reviewAnswers.length : null
const new7 = sum(last7, (d) => d.newItems)

const SKILLS = {
  'Розуміння (читання)': ['recognize', 'reverse', 'cloze'],
  'Аудіювання': ['listen_choice', 'listen_tiles', 'dialogue'],
  'Побудова речень': ['recall_tiles', 'grammar_order'],
  'Граматика': ['grammar_choice', 'grammar_order'],
  'Говоріння': ['shadow', 'speak_translate'],
  'Співбесіда': ['interview_read', 'interview_speak'],
}
const skill = (acc, exs) => {
  let n = 0
  let s = 0
  for (const e of exs) if (acc[e]) ((n += acc[e].n), (s += acc[e].score))
  return { n, acc: n ? s / n : null }
}
const pct = (x) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`)

// per unit accuracy & grammar
const unitStats = {}
for (const e of events) {
  if (e.type !== 'answer' || e.grade === undefined || !e.item) continue
  const u = unitOf(e.item)
  const r = (unitStats[u] ||= { n: 0, s: 0, gn: 0, gs: 0 })
  r.n++
  r.s += gradeScore(e.grade)
  if (e.ex === 'grammar_choice' || e.ex === 'grammar_order') ((r.gn++), (r.gs += gradeScore(e.grade)))
}

// interview
const interview = events.filter((e) => e.type === 'answer' && (e.ex === 'interview_read' || e.ex === 'interview_speak') && e.grade !== undefined)
const speech = events.filter((e) => e.type === 'answer' && typeof e.score === 'number' && (e.ex === 'shadow' || e.ex === 'speak_translate'))
const hours = new Array(24).fill(0)
for (const e of events) if (e.type === 'session_start') hours[new Date(e.t).getHours()]++

// ---------- recommendations ----------
const recs = []
const planned = plan.newPerDay ?? data.settings?.newPerDay ?? 12
const limit = Math.min(planned, data.settings?.newPerDay ?? planned)
const suggestedPlan = { newPerDay: limit === 0 ? 0 : planned, focus: [], suspend: [...suspended] }
const avg7 = sum(last7, (d) => d.ms) / 7 / 60000
if (avg7 < 5) recs.push(`Середня практика за 7 днів — ${avg7.toFixed(1)} хв/день. Ціль — 15–25 хв (замість Instagram). Спробуйте сесії по 2 хв і режим 🎧 у дорозі.`)
if (limit > 0 && retention !== null && reviewAnswers.length >= 20) {
  if (retention < 0.8) {
    suggestedPlan.newPerDay = Math.min(limit, Math.max(5, Math.round(limit * 0.75)))
    if (suggestedPlan.newPerDay < planned) recs.push(`Утримання на повтореннях ${pct(retention)} (< 80%): забагато нового. Зменшити newPerDay до ${suggestedPlan.newPerDay}.`)
  } else if (planned < 30 && retention > 0.92 && summary.total.due < 30 && new7 >= planned * 4) {
    suggestedPlan.newPerDay = Math.min(30, Math.round(planned * 1.25))
    recs.push(`Утримання ${pct(retention)} — дуже добре, можна пришвидшитись: newPerDay → ${suggestedPlan.newPerDay}.`)
  }
}
for (const [name, exs] of Object.entries(SKILLS)) {
  const r = skill(acc7, exs)
  if (r.n >= 10 && r.acc < 0.7) recs.push(`Навичка «${name}»: ${pct(r.acc)} за 7 днів (${r.n} відповідей) — потрібна додаткова практика.`)
}
if (modeMs.speak < 0.1 * sum(daily, (d) => d.ms) && sum(daily, (d) => d.ms) > 30 * 60000) recs.push('Говоріння < 10% часу. Для співбесід важливо говорити вголос: хоча б 1 сесія 🗣️ на день.')
const leeches = weak.filter((w) => (w.lapses ?? 0) >= 4)
if (leeches.length) recs.push(`«П'явки» (≥4 провали): ${leeches.map((l) => l.id).join(', ')} — переписати простіше або розбити на дві фрази.`)
suggestedPlan.focus = weak.filter((w) => (w.lapses ?? 0) < 4).slice(0, 15).map((w) => w.id)
for (const [u, r] of Object.entries(unitStats)) if (r.gn >= 6 && r.gs / r.gn < 0.65) recs.push(`Граматика юніту ${u}: ${pct(r.gs / r.gn)} — додати 4–6 вправ на цю тему або повторити пояснення.`)
const lowSpeech = speech.filter((e) => e.score < 0.6)
if (speech.length >= 15 && lowSpeech.length / speech.length > 0.35) recs.push(`У ${pct(lowSpeech.length / speech.length)} спроб говоріння розпізнано < 60% слів — більше shadowing повільним аудіо; перевірити слова зі списку «часто пропущені».`)
if (!recs.length) recs.push('Все йде добре — продовжуйте в тому ж темпі.')

// ---------- report ----------
const date = new Date().toLocaleDateString('sv') // local date, YYYY-MM-DD
const first = events.length ? new Date(events.reduce((min, e) => Math.min(min, e.t), Infinity)) : null
const lastT = events.length ? new Date(events.reduce((max, e) => Math.max(max, e.t), -Infinity)) : null
const L = []
L.push(`# Pauza — звіт про прогрес (${date})`, '')
L.push(`Дані: \`${file.replace(ROOT + '/', '')}\` · експорт ${data.exportedAt} · застосунок v${data.version} · період ${first?.toLocaleDateString('uk-UA') ?? '—'} – ${lastT?.toLocaleDateString('uk-UA') ?? '—'}`, '')
L.push('## Підсумок', '')
L.push(`- Активних днів: **${activeDays.length}** (за 14 днів: ${last14.filter((d) => d.ms >= 60000).length}), серія: **${streak(daily, now)}** дн.`)
L.push(`- Хвилин: усього **${min(sum(daily, (d) => d.ms))}**, за 7 днів **${min(sum(last7, (d) => d.ms))}** (≈${avg7.toFixed(1)}/день), попередні 7: ${min(sum(daily.filter((d) => d.day >= dayKey(now - 13 * DAY_MS) && d.day < dayKey(now - 6 * DAY_MS)), (d) => d.ms))}`)
L.push(`- Сесій: ${sessions.length}, середня тривалість ${sessions.length ? (sum(sessions, (e) => e.dur || 0) / sessions.length / 60000).toFixed(1) : 0} хв`)
L.push(`- Режими (хв): 🗣️ ${min(modeMs.speak)} · 👀🎧 ${min(modeMs.seehear)} · 👀 ${min(modeMs.see)} · 🎧 ${min(modeMs.hear)}`)
L.push(`- Елементів у вивченні: **${srsList.length}** (learning ${summary.total.learning}, review ${summary.total.review}), засвоєно (інтервал ≥ 21 д): **${summary.total.mature}**, на повтор зараз: ${summary.total.due}`)
L.push(`- Нових за 7 днів: ${new7} (план: ${plan.newPerDay ?? '?'} / день, налаштування: ${data.settings?.newPerDay ?? '?'})`)
L.push(`- Утримання на повтореннях: **${pct(retention)}** (${reviewAnswers.length} відповідей; ціль 85–90%)`, '')

L.push('## Навички (точність)', '', '| Навичка | 7 днів | попередні 7 | усього | відповідей |', '|---|---|---|---|---|')
for (const [name, exs] of Object.entries(SKILLS)) {
  const a = skill(acc7, exs)
  L.push(`| ${name} | ${pct(a.acc)} | ${pct(skill(accPrev, exs).acc)} | ${pct(skill(accAll, exs).acc)} | ${skill(accAll, exs).n} |`)
}
L.push('', '## Типи вправ (усього)', '', '| Вправа | n | точність | сер. час, с | мовлення (схожість) |', '|---|---|---|---|---|')
for (const [ex, r] of Object.entries(accAll).sort((a, b) => b[1].n - a[1].n)) L.push(`| ${ex} | ${r.n} | ${pct(r.accuracy)} | ${(r.avgMs / 1000).toFixed(1)} | ${r.speechAvg === null ? '—' : pct(r.speechAvg)} |`)

L.push('', '## Юніти', '', '| Юніт | введено | засвоєно | точність | граматика | провали |', '|---|---|---|---|---|---|')
for (const u of units) {
  const s = summary.units[u.id] || { introduced: 0, mature: 0, lapses: 0 }
  const r = unitStats[u.id]
  if (!s.introduced && !r) continue
  L.push(`| ${u.id} ${u.title} | ${s.introduced}/${totals[u.id]} | ${s.mature} | ${r ? pct(r.s / r.n) : '—'} | ${r?.gn ? pct(r.gs / r.gn) : '—'} | ${s.lapses} |`)
}

L.push('', '## Складні елементи', '')
if (!weak.length) L.push('Немає — чудово.')
else {
  L.push('| id | текст | спроб | остання точність | провали | почуто (мовлення) |', '|---|---|---|---|---|---|')
  for (const w of weak) L.push(`| ${w.id} | ${(textOf(w.id) || '').replace(/\|/g, '/')} | ${w.n} | ${pct(w.recentAccuracy)} | ${w.lapses ?? 0} | ${w.heard.map((h) => `«${h.heard}» ${pct(h.score)}`).join('; ').replace(/\|/g, '/')} |`)
}

L.push('', '## Говоріння', '')
L.push(`Спроб: ${speech.length}, середня схожість: ${pct(speech.length ? sum(speech, (e) => e.score) / speech.length : null)}`)
if (missed.length) L.push('', `Часто пропущені/нерозпізнані слова: ${missed.map(([w, n]) => `${w} (${n})`).join(', ')}`)
const worst = [...speech].sort((a, b) => a.score - b.score).slice(0, 8)
if (worst.length) {
  L.push('', 'Найгірші спроби:')
  for (const e of worst) L.push(`- ${e.item}: «${e.extra?.target || textOf(e.item)}» → почуто «${e.heard}» (${pct(e.score)})`)
}

L.push('', '## Співбесіда', '')
if (!interview.length) L.push('Ще не було відповідей на питання співбесіди.')
else {
  const byQ = new Map()
  for (const e of interview) byQ.set(e.item, [...(byQ.get(e.item) || []), e])
  L.push('| питання | спроб | самооцінка (0–3) | ключові фрази (вголос) |', '|---|---|---|---|')
  for (const [id, list] of byQ) {
    const cov = list.filter((e) => typeof e.score === 'number')
    L.push(`| ${id}: ${textOf(id)} | ${list.length} | ${(sum(list, (e) => e.grade) / list.length).toFixed(1)} | ${cov.length ? pct(sum(cov, (e) => e.score) / cov.length) : '—'} |`)
  }
}

L.push('', '## Коли займаюсь (початок сесій за годинами)', '', '```')
const maxH = Math.max(1, ...hours)
for (let h = 6; h < 24; h++) if (hours[h] || (h >= 7 && h <= 23)) L.push(`${String(h).padStart(2, '0')}:00 ${'█'.repeat(Math.round((hours[h] / maxH) * 30))} ${hours[h] || ''}`)
L.push('```')

L.push('', '## Рекомендації', '')
for (const r of recs) L.push(`- ${r}`)
L.push('', '### Запропонований патч для `content/plan.json`', '', '```json', JSON.stringify(suggestedPlan, null, 2), '```', '')
L.push('_Як застосувати: див. docs/WORKFLOW.md._')

const md = L.join('\n')
const outDir = join(ROOT, 'reports')
mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, `report-${date}.md`), md)
writeFileSync(join(outDir, 'latest.md'), md)
const machine = {
  date,
  source: file,
  version: data.version,
  totals: { minutes: min(sum(daily, (d) => d.ms)), minutes7: min(sum(last7, (d) => d.ms)), activeDays: activeDays.length, sessions: sessions.length, items: srsList.length, mature: summary.total.mature, due: summary.total.due, new7 },
  retention,
  modesMinutes: Object.fromEntries(Object.entries(modeMs).map(([k, v]) => [k, min(v)])),
  skills7: Object.fromEntries(Object.entries(SKILLS).map(([k, v]) => [k, skill(acc7, v)])),
  exercises: accAll,
  units: Object.fromEntries(Object.entries(unitStats).map(([u, r]) => [u, { accuracy: r.s / r.n, grammar: r.gn ? r.gs / r.gn : null, ...(summary.units[u] || {}) }])),
  weak: weak.map((w) => ({ ...w, text: textOf(w.id) })),
  leeches: leeches.map((l) => l.id),
  missedWords: missed,
  recommendations: recs,
  suggestedPlan,
}
writeFileSync(join(outDir, `summary-${date}.json`), JSON.stringify(machine, null, 2))
console.log(md)
console.log(`\n→ reports/report-${date}.md, reports/summary-${date}.json`)
