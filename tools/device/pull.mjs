#!/usr/bin/env node
// Pull learning progress from the phone into data/ (private, gitignored).
// Usage: npm run device:pull [-- --local]
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { ROOT, APP_URL, appSession, closeTab } from './cdp.mjs'

const s = await appSession()
try {
  const data = await s.evaluate('window.pauza.exportData()')
  if (data?.app !== 'pauza' || !Array.isArray(data.events) || !Array.isArray(data.srs)) throw new Error('Invalid Pauza snapshot')
  const dir = join(ROOT, 'data')
  mkdirSync(dir, { recursive: true })
  const stamp = `${new Date().toISOString().replace(/[:T]/g, '-')}-${randomUUID()}`
  const json = JSON.stringify(data)
  const tmp = join(dir, `.latest-${stamp}.tmp`)
  writeFileSync(join(dir, `progress-${stamp}.json`), json, { flag: 'wx' })
  try {
    writeFileSync(tmp, json, { flag: 'wx' })
    renameSync(tmp, join(dir, 'latest.json'))
  } finally {
    rmSync(tmp, { force: true })
  }
  const lastT = data.events.reduce((max, e) => Math.max(max, e.t), -Infinity)
  const last = Number.isFinite(lastT) ? new Date(lastT).toLocaleString('uk-UA') : '—'
  console.log(`✓ pulled from ${APP_URL}: app v${data.version}, ${data.srs.length} items in SRS, ${data.events.length} events, last activity ${last}`)
  console.log(`  saved data/progress-${stamp}.json (+ data/latest.json). Next: npm run analyze`)
} finally {
  s.close()
  if (s.opened) await closeTab(s.target.id)
}
