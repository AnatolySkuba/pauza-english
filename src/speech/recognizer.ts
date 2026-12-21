// Thin wrapper around the Web Speech API (Chrome on Android uses Google speech recognition).

type SR = any

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
}

/**
 * Android Chrome in continuous mode sometimes repeats earlier text in later final segments
 * ("I worked" + "I worked on payments"). Merge segments that extend or repeat the previous one.
 */
export function mergeSegments(segs: string[]): string {
  const out: string[] = []
  for (const raw of segs) {
    const s = raw.trim()
    if (!s) continue
    const prev = out[out.length - 1]
    const lp = prev?.toLowerCase()
    const ls = s.toLowerCase()
    if (prev && ls.startsWith(lp!)) out[out.length - 1] = s
    else if (prev && lp!.endsWith(ls)) continue
    else out.push(s)
  }
  return out.join(' ')
}

export interface Recognition {
  /** resolves with recognized alternatives (best first) */
  result: Promise<{ alternatives: string[]; error?: string }>
  stop(): void
  abort(): void
}

/**
 * Start listening. `continuous` keeps listening through pauses until stop() (long interview answers).
 */
export function listen(opts: { lang?: string; continuous?: boolean; onInterim?: (text: string) => void; maxMs?: number } = {}): Recognition {
  const Ctor: SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  const rec: SR = new Ctor()
  rec.lang = opts.lang || 'en-US'
  rec.interimResults = true
  rec.maxAlternatives = 5
  rec.continuous = !!opts.continuous
  const finals: string[][] = []
  let error: string | undefined
  let stopTimer: ReturnType<typeof setTimeout> | undefined
  let watchdog: ReturnType<typeof setTimeout> | undefined
  let settled = false
  let resolveFn: (r: { alternatives: string[]; error?: string }) => void = () => {}

  const finish = () => {
    if (settled) return
    settled = true
    if (stopTimer) clearTimeout(stopTimer)
    if (watchdog) clearTimeout(watchdog)
    const parts = finals.filter(Boolean)
    if (!parts.length) return resolveFn({ alternatives: [], error: error || 'no-speech' })
    if (parts.length === 1) return resolveFn({ alternatives: parts[0], error })
    // continuous: join best transcripts of each segment
    resolveFn({ alternatives: [mergeSegments(parts.map((p) => p[0]))], error })
  }
  const result = new Promise<{ alternatives: string[]; error?: string }>((resolve) => (resolveFn = resolve))

  rec.onresult = (e: any) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) finals[i] = Array.from(r as ArrayLike<any>).map((a: any) => String(a.transcript).trim())
      else interim += r[0].transcript
    }
    const sofar = mergeSegments(finals.filter(Boolean).map((a) => a[0]))
    opts.onInterim?.(`${sofar} ${interim}`.trim())
  }
  rec.onerror = (e: any) => {
    error = e.error
  }
  rec.onend = finish
  try {
    rec.start()
  } catch (e) {
    error = 'start-failed'
    finish()
  }
  const max = opts.maxMs ?? 15000
  stopTimer = setTimeout(() => {
    try {
      rec.stop()
    } catch {
      /* ignore */
    }
  }, max)
  // some engines never fire "end" after errors — settle anyway
  watchdog = setTimeout(finish, max + 5000)
  const stopSafe = () => {
    try {
      rec.stop()
    } catch {
      finish()
    }
  }
  const abortSafe = () => {
    try {
      rec.abort()
    } catch {
      /* ignore */
    }
    finish()
  }
  return { result, stop: stopSafe, abort: abortSafe }
}

export function speechErrorUk(err?: string): string {
  switch (err) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Немає доступу до мікрофона. Дозвольте його в налаштуваннях браузера.'
    case 'no-speech':
      return 'Нічого не почуто. Спробуйте ще раз ближче до мікрофона.'
    case 'network':
      return 'Розпізнавання мови потребує інтернету.'
    case 'audio-capture':
      return 'Мікрофон недоступний.'
    case 'start-failed':
      return 'Не вдалося запустити розпізнавання. Спробуйте ще раз.'
    default:
      return err ? `Помилка розпізнавання: ${err}` : ''
  }
}
