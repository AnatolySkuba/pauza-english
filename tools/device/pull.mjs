#!/usr/bin/env node
// Pull learning progress from the phone into data/ (private, gitignored).
// Usage: npm run device:pull [-- --local]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, APP_URL, appSession, closeTab } from './cdp.mjs'

const s = await appSession()
try {
  const data = await s.evaluate('window.pauza.exportData()')
  const dir = join(ROOT, 'data')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16)
  const json = JSON.stringify(data)
  writeFileSync(join(dir, `progress-${stamp}.json`), json)
  writeFileSync(join(dir, 'latest.json'), json)
  const last = data.events.length ? new Date(Math.max(...data.events.map((e) => e.t))).toLocaleString('uk-UA') : '—'
  console.log(`✓ pulled from ${APP_URL}: app v${data.version}, ${data.srs.length} items in SRS, ${data.events.length} events, last activity ${last}`)
  console.log(`  saved data/progress-${stamp}.json (+ data/latest.json). Next: npm run analyze`)
} finally {
  s.close()
  if (s.opened) await closeTab(s.target.id)
}
