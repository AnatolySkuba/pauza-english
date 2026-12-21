#!/usr/bin/env node
// Desktop smoke test: drives the built app (vite preview) in headless Chrome with a phone-sized
// viewport, clicks through sessions in every mode and saves screenshots to /tmp/pauza-shots.
// Usage: npx vite preview &  node tools/e2e/smoke.mjs [url]
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { session, sleep } from '../device/cdp.mjs'

const URL_ = process.argv[2] || 'http://127.0.0.1:4173/pauza-english/'
const SHOTS = '/tmp/pauza-shots'
const PORT = 9333
rmSync(SHOTS, { recursive: true, force: true })
mkdirSync(SHOTS, { recursive: true })
rmSync('/tmp/pauza-chrome', { recursive: true, force: true })

const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=/tmp/pauza-chrome', '--no-first-run',
  '--autoplay-policy=no-user-gesture-required', '--window-size=412,915', 'about:blank',
], { stdio: 'ignore' })

let ok = true
const errors = []
try {
  let ver
  for (let i = 0; i < 160 && !ver; i++) {
    ver = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json()).catch(() => null)
    if (!ver) await sleep(250)
  }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  const s = await session(t.webSocketDebuggerUrl)
  await s.send('Runtime.enable')
  await s.send('Log.enable')
  await s.send('Page.enable')
  await s.send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true })
  await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })

  const shot = async (name) => {
    const { data } = await s.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(data, 'base64'))
  }
  const ev = (expr) => s.evaluate(expr)
  const nav = async (hash) => {
    await ev(`location.hash = ${JSON.stringify(hash)}`)
    await sleep(700)
  }

  // collect errors
  const origOnMsg = null
  void origOnMsg
  await s.send('Page.navigate', { url: URL_ })
  for (let i = 0; i < 40; i++) {
    if (await ev('!!(window.pauza && window.pauza.version)').catch(() => false)) break
    await sleep(250)
  }
  await sleep(800)
  await ev(`window.__errs = []; window.addEventListener('error', e => window.__errs.push(String(e.message))); window.addEventListener('unhandledrejection', e => window.__errs.push(String(e.reason && (e.reason.stack || e.reason))))`)
  await shot('01-home')

  // generic clicker: answer whatever exercise is on screen
  const clickStep = `(() => {
    const btns = [...document.querySelectorAll('button')]
    const byText = (re) => btns.find(b => re.test(b.textContent.trim()) && !b.disabled)
    const tiles = [...document.querySelectorAll('.tile:not(.used)')]
    const next = byText(/^(Далі|Зрозуміло|До запитань)/)
    if (next) { next.click(); return 'next:' + next.textContent.trim().slice(0, 20) }
    const opts = [...document.querySelectorAll('.opt')]
    if (opts.length && !document.querySelector('.opt.correct')) { opts[Math.floor(Math.random()*opts.length)].click(); return 'opt' }
    const giveUp = byText(/Не знаю/); if (giveUp && tiles.length) { giveUp.click(); return 'tiles-giveup' }
    const reveal = byText(/Показати зразок/); if (reveal) { reveal.click(); return 'reveal' }
    const rate = byText(/Добре/); if (rate) { rate.click(); return 'rate' }
    const self = byText(/Вийшло/); if (self) { self.click(); return 'self' }
    const showAns = byText(/Показати відповідь/); if (showAns) { showAns.click(); return 'show' }
    const cant = byText(/Не можу говорити/); if (cant) { cant.click(); return 'cant-speak' }
    const done = byText(/На головну/); if (done) return 'summary'
    return 'none:' + document.body.innerText.slice(0, 80).replace(/\\n/g, ' ')
  })()`
  for (const mode of ['see', 'seehear', 'speak']) {
    await nav(`#/session/${mode}`)
    const log = []
    for (let i = 0; i < 40; i++) {
      const pill = await ev(`(document.querySelector('.pill')||{}).textContent || ''`)
      if (i < 14) await shot(`${mode}-${String(i).padStart(2, '0')}`)
      const r = await ev(clickStep)
      log.push(`${pill.trim().slice(0, 28)} → ${r}`)
      if (r === 'summary' || r.startsWith('none')) break
      await sleep(350)
    }
    console.log(`\n[${mode}]`, log.join('\n  '))
    await ev(`([...document.querySelectorAll('button')].find(b=>/На головну|✕/.test(b.textContent))||{click(){}}).click()`)
    await sleep(600)
  }

  await nav('#/progress')
  await shot('20-progress')
  await nav('#/unit/u01')
  await shot('21-unit')
  await nav('#/units')
  await shot('22-units')
  await nav('#/settings')
  await shot('23-settings')

  // listen mode: build a 3-minute mix
  await nav('#/listen')
  await ev(`[...document.querySelectorAll('.tile')].find(b=>b.textContent.trim()==='3 хв').click()`)
  await ev(`[...document.querySelectorAll('button')].find(b=>/Почати/.test(b.textContent)).click()`)
  for (let i = 0; i < 120; i++) {
    const st = await ev(`document.querySelector('.mic') ? 'play' : (document.body.innerText.match(/Готую аудіо… \\d+\\/\\d+/)||['?'])[0]`)
    if (st === 'play') break
    await sleep(500)
  }
  await sleep(2500)
  await shot('30-listen')
  console.log('\n[listen]', await ev(`document.querySelector('.card').innerText.slice(0,120)`), '|', await ev(`[...document.querySelectorAll('.row.small.muted span')].map(x=>x.textContent).join(' / ')`))

  const summary = await ev('JSON.stringify(window.pauza.summary())')
  const exp = await ev('window.pauza.exportData().then(d => ({events: d.events.length, srs: d.srs.length, types: [...new Set(d.events.map(e => e.type + ":" + (e.ex||"")))]}))')
  console.log('\nsummary', summary)
  console.log('export', JSON.stringify(exp))
  const errs = await ev('window.__errs')
  if (errs.length) {
    ok = false
    errors.push(...errs)
  }
  s.close()
} catch (e) {
  ok = false
  errors.push(String(e.stack || e))
} finally {
  chrome.kill()
}
if (errors.length) console.log('\nERRORS:\n' + errors.join('\n'))
console.log(`\nscreenshots: ${SHOTS}  ${ok ? '✓ no errors' : '✗ errors'}`)
process.exit(ok ? 0 : 1)
