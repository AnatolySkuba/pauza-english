// Types for audio.js (shared by the app and Node tools)
export interface ClipDesc {
  voice: string
  text: string
  key: string
}
export const VOICES: Record<string, { engine: 'kokoro' | 'say'; voice: string; lang: string }>
export function cyrb53(str: string, seed?: number): number
export function clipKey(voice: string, text: string): string
export function dialogueVoice(dialogueIndex: number, speaker: 'A' | 'B'): string
export const clips: {
  phraseEn(p: { en: string; say?: string }): ClipDesc
  phraseEnAlt(p: { en: string; say?: string }): ClipDesc
  phraseUk(p: { uk: string }): ClipDesc
  vocabEn(v: { en: string; say?: string }): ClipDesc
  vocabExample(v: { example: string }): ClipDesc
  vocabUk(v: { uk: string }): ClipDesc
  grammarExample(x: { en: string }): ClipDesc
  orderAnswer(x: { answer: string }): ClipDesc
  orderUk(x: { uk: string }): ClipDesc
  dialogueLine(dIndex: number, l: { s: 'A' | 'B'; en: string; say?: string }): ClipDesc
  interviewQ(q: { q: string }): ClipDesc
  interviewQUk(q: { qUk: string }): ClipDesc
  interviewAnswer(q: { answer: string }): ClipDesc
}
export function unitClips(unit: unknown): ClipDesc[]
