// Types for text.js (shared by the app and Node tools)
export interface CompareResult {
  score: number
  dist: number
  expected: string[]
  heard: string[]
  matched: boolean[]
}
export function normWords(s: string): string[]
export function normText(s: string): string
export function compareWords(expected: string, heard: string): CompareResult
export function bestMatch(expectedList: string[], heardList: string[]): CompareResult & { target: string; heardText: string }
export function containsPhrase(text: string, phrase: string): boolean
export function tiles(s: string): string[]
export function clozeWordIndex(s: string): number
