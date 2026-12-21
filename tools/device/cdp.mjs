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
  return execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 })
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
    const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(1000) })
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
  const r = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(5000) })
  return (await r.json()).filter((t) => t.type === 'page')
}

export async function openTab(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT', signal: AbortSignal.timeout(5000) })
  return r.json()
}

export async function closeTab(id) {
  await fetch(`http://127.0.0.1:${PORT}/json/close/${id}`, { signal: AbortSignal.timeout(2000) }).catch(() => {})
}

/** Minimal CDP session over WebSocket. */
export async function session(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let id = 0
  let failure
  const pending = new Map()
  function disconnect(error) {
    if (failure) return
    failure = error
    for (const finish of pending.values()) finish(failure)
    ws.close()
  }
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error('CDP websocket connection timeout')), 5000)
    function fail(error) {
      clearTimeout(timer)
      reject(error)
      disconnect(error)
    }
    ws.onopen = () => {
      clearTimeout(timer)
      resolve()
    }
    ws.onerror = () => fail(new Error('CDP websocket failed'))
    ws.onclose = () => fail(new Error('CDP websocket closed'))
  })
  ws.onmessage = (m) => {
    try {
      const msg = JSON.parse(m.data.toString())
      pending.get(msg.id)?.(msg.error ? new Error(msg.error.message) : null, msg.result)
    } catch (error) {
      disconnect(error)
    }
  }
  const send = (method, params = {}, timeoutMs = 120000) =>
    new Promise((resolve, reject) => {
      if (failure) return reject(failure)
      const i = ++id
      const timer = setTimeout(() => finish(new Error(`${method} timeout`)), timeoutMs)
      function finish(error, value) {
        clearTimeout(timer)
        pending.delete(i)
        if (error) reject(error)
        else resolve(value)
      }
      pending.set(i, finish)
      try {
        ws.send(JSON.stringify({ id: i, method, params }))
      } catch (error) {
        finish(error)
      }
    })
  const evaluate = async (expression, { timeoutMs = 120000 } = {}) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeoutMs)
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  return {
    send, evaluate,
    get closed() { return !!failure },
    close: () => disconnect(new Error('CDP session closed')),
  }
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
  let s
  try {
    s = await session(t.webSocketDebuggerUrl)
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      try {
        const ok = await s.evaluate('!!(window.pauza && window.pauza.version)', { timeoutMs: Math.min(1500, deadline - Date.now()) })
        if (ok) return { ...s, target: t, opened }
      } catch (error) {
        if (s.closed) throw error
        // A page navigation can briefly invalidate the execution context.
      }
      await sleep(Math.min(300, Math.max(0, deadline - Date.now())))
    }
    throw new Error('App did not become ready (window.pauza missing). Is the deployed version up to date?')
  } catch (error) {
    s?.close()
    if (opened) await closeTab(t.id)
    throw error
  }
}
