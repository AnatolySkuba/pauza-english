// Types for stats.js
export const DAY_MS: number
export const MODES: string[]
export function dayKey(ts: number): string
export function gradeScore(g: number): number
export interface DayActivity {
  day: string
  ms: number
  byMode: Record<'speak' | 'seehear' | 'see' | 'hear', number>
  sessions: number
  answers: number
  score: number
  newItems: number
}
export function dailyActivity(events: any[]): DayActivity[]
export function streak(daily: DayActivity[], now?: number, minMinutes?: number): number
export interface ExAccuracy {
  n: number
  score: number
  accuracy: number
  avgMs: number
  speechAvg: number | null
}
export function accuracyByExercise(events: any[], from?: number, to?: number): Record<string, ExAccuracy>
export interface ItemHist {
  id: string
  n: number
  fails: number
  accuracy: number
  recentAccuracy: number
  last: number
  heard: { heard: string; score?: number }[]
  lapses?: number
  ease?: number
}
export function itemHistory(events: any[]): Map<string, ItemHist>
export function weakItems(events: any[], srsById: Map<string, any>, limit?: number): ItemHist[]
export function srsSummary(
  srsList: any[],
  unitOf: (id: string) => string | undefined,
  now?: number,
): { total: { learning: number; review: number; mature: number; due: number }; units: Record<string, { introduced: number; mature: number; learning: number; lapses: number }> }
export function missedWords(events: any[], textOf: (id: string) => string | undefined, normWords: (s: string) => string[], limit?: number): [string, number][]
