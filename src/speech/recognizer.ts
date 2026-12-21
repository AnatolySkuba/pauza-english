// Thin wrapper around the Web Speech API (Chrome on Android uses Google speech recognition).

type SR = any

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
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
  let timer: ReturnType<typeof setTimeout> | undefined

  const result = new Promise<{ alternatives: string[]; error?: string }>((resolve) => {
    rec.onresult = (e: any) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) finals[i] = Array.from(r as ArrayLike<any>).map((a: any) => String(a.transcript).trim())
        else interim += r[0].transcript
      }
      const sofar = finals.filter(Boolean).map((a) => a[0]).join(' ')
      opts.onInterim?.(`${sofar} ${interim}`.trim())
    }
    rec.onerror = (e: any) => {
      error = e.error
    }
    rec.onend = () => {
      if (timer) clearTimeout(timer)
      const parts = finals.filter(Boolean)
      if (!parts.length) return resolve({ alternatives: [], error: error || 'no-speech' })
      if (parts.length === 1) return resolve({ alternatives: parts[0], error })
      // continuous: join best transcripts of each segment
      resolve({ alternatives: [parts.map((p) => p[0]).join(' ')], error })
    }
  })
  try {
    rec.start()
  } catch {
    /* already started */
  }
  if (opts.maxMs) timer = setTimeout(() => rec.stop(), opts.maxMs)
  return { result, stop: () => rec.stop(), abort: () => rec.abort() }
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
    default:
      return err ? `Помилка розпізнавання: ${err}` : ''
  }
}
