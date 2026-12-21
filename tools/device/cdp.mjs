// Talk to the Pauza app on the Android phone over USB using adb + Chrome DevTools Protocol.
// Requirements: `adb` (brew install --cask android-platform-tools), USB debugging allowed on the phone.
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const cfgPath = join(ROOT, 'tools/config.json')
const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {}
/** App URL on the phone: production by default, `--local` for the dev preview through `adb reverse`. */
export const APP_URL = process.env.PAUZA_URL || (process.argv.includes('--local') ? cfg.localUrl : cfg.appUrl)
const PORT = Number(process.env.CDP_PORT || 9222)

export function adb(...args) {
  return execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

export function ensureDevice() {
  let out
  try {
    out = adb('devices')
  } catch {
    throw new Error('adb not found. Install it: brew install --cask android-platform-tools')
  }
  if (/\tunauthorized/.test(out)) throw new Error('Phone is connected but not authorized: unlock it and tap "Allow USB debugging".')
  if (!/\tdevice\b/.test(out)) throw new Error('No phone found. Connect it by USB and enable USB debugging (Developer options).')
  if (process.argv.includes('--local')) {
    const port = new URL(APP_URL).port || '80'
    adb('reverse', `tcp:${port}`, `tcp:${port}`)
  }
}

async function cdpUp() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
    return r.ok
  } catch {
    return false
  }
}

/** Forward the Chrome DevTools socket; start Chrome if it isn't running. */
export async function connect() {
  ensureDevice()
  adb('forward', `tcp:${PORT}`, 'localabstract:chrome_devtools_remote')
  if (await cdpUp()) return
  adb('shell', 'am', 'start', '-n', 'com.android.chrome/com.google.android.apps.chrome.Main')
  for (let i = 0; i < 20 && !(await cdpUp()); i++) await sleep(500)
  if (!(await cdpUp())) throw new Error('Chrome DevTools socket not reachable. Open Chrome on the phone once and retry.')
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function targets() {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/list`)
  return (await r.json()).filter((t) => t.type === 'page')
}

export async function openTab(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  return r.json()
}

export async function closeTab(id) {
  await fetch(`http://127.0.0.1:${PORT}/json/close/${id}`).catch(() => {})
}

/** Minimal CDP session over WebSocket. */
export async function session(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = () => rej(new Error('CDP websocket failed (is DevTools for this tab open elsewhere?)'))
  })
  let id = 0
  const pending = new Map()
  ws.onmessage = (m) => {
    const msg = JSON.parse(typeof m.data === 'string' ? m.data : m.data.toString())
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result)
    }
  }
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id
      pending.set(i, { res, rej })
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  const evaluate = async (expression, { timeoutMs = 120000 } = {}) => {
    const r = await Promise.race([
      send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }),
      sleep(timeoutMs).then(() => {
        throw new Error('evaluate timeout')
      }),
    ])
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  return { send, evaluate, close: () => ws.close() }
}

/** Find (or open) a tab with the app and wait until window.pauza is ready. */
export async function appSession({ open = true } = {}) {
  if (!APP_URL) throw new Error('App URL unknown: set appUrl in tools/config.json or PAUZA_URL')
  await connect()
  const base = APP_URL.replace(/#.*$/, '')
  let t = (await targets()).find((x) => x.url.startsWith(base))
  let opened = false
  if (!t) {
    if (!open) throw new Error(`App is not open on the phone (${base})`)
    t = await openTab(APP_URL)
    opened = true
  }
  const s = await session(t.webSocketDebuggerUrl)
  for (let i = 0; i < 60; i++) {
    const ok = await s.evaluate('!!(window.pauza && window.pauza.version)').catch(() => false)
    if (ok) return { ...s, target: t, opened }
    await sleep(500)
  }
  s.close()
  throw new Error('App did not become ready (window.pauza missing). Is the deployed version up to date?')
}
