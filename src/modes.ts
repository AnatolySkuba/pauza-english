import type { Mode } from './types'

export const MODES: Record<Mode, { icon: string; title: string; sub: string }> = {
  speak: { icon: '🗣️', title: 'Можу говорити', sub: 'бачу · чую · говорю' },
  seehear: { icon: '👀🎧', title: 'Без голосу', sub: 'бачу · чую' },
  see: { icon: '👀', title: 'Тихо', sub: 'тільки дивлюсь' },
  hear: { icon: '🎧', title: 'Тільки слухаю', sub: 'екран можна вимкнути' },
}

export const MODE_ORDER: Mode[] = ['speak', 'seehear', 'see', 'hear']
