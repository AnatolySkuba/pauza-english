// ---------- Content (see docs/CONTENT_GUIDE.md) ----------
export type Level = 'B1' | 'B1+' | 'B2'

export interface Phrase {
  id: string
  en: string
  uk: string
  say?: string
  noteUk?: string
  alt?: string[]
  tags?: string[]
}

export interface Vocab {
  id: string
  en: string
  uk: string
  example: string
  exampleUk: string
  say?: string
}

export interface ChoiceExercise {
  id: string
  type: 'choice'
  prompt: string
  options: string[]
  answer: number
  explanationUk: string
}

export interface OrderExercise {
  id: string
  type: 'order'
  uk: string
  answer: string
  explanationUk?: string
}

export type GrammarExercise = ChoiceExercise | OrderExercise

export interface Grammar {
  id: string
  title: string
  titleUk: string
  explanationUk: string
  examples: { en: string; uk: string }[]
  exercises: GrammarExercise[]
}

export interface DialogueLine {
  s: 'A' | 'B'
  en: string
  uk: string
  say?: string
}

export interface Dialogue {
  id: string
  title: string
  contextUk: string
  speakers: { A: string; B: string }
  lines: DialogueLine[]
  questions: { id: string; q: string; options: string[]; answer: number }[]
}

export interface InterviewQ {
  id: string
  q: string
  qUk: string
  tipsUk: string
  answer: string
  keyPhrases: string[]
  followUps?: string[]
}

export interface AiPractice {
  id: string
  titleUk: string
  prompt: string
}

export interface Unit {
  id: string
  order: number
  title: string
  titleUk: string
  level: Level
  goalsUk: string[]
  phrases: Phrase[]
  vocab: Vocab[]
  grammar?: Grammar
  dialogues: Dialogue[]
  interview: InterviewQ[]
  aiPractice?: AiPractice[]
}

export interface CourseUnitMeta {
  id: string
  title: string
  titleUk: string
  level: Level
  grammar: string
  topics: string
  interview: string
}

export interface Course {
  id: string
  title: string
  titleUk: string
  defaults: { newPerDay: number; sessionMinutes: number }
  units: CourseUnitMeta[]
}

/** content/plan.json — adjustable by the analysis workflow (docs/WORKFLOW.md) */
export interface Plan {
  version: number
  updated: string
  newPerDay: number
  sessionMinutes: number
  /** share of new items taken from the personal pack (0..1) when it is installed */
  personalShare: number
  unitOrder?: string[]
  /** item ids to practise more often */
  focus: string[]
  /** item ids to hide */
  suspend: string[]
  notes?: string
}

// ---------- Learning items (derived from content) ----------
export type ItemKind = 'grammarIntro' | 'phrase' | 'vocab' | 'grammar' | 'dialogue' | 'interview'

export interface Item {
  id: string
  kind: ItemKind
  unitId: string
  /** position in the unit's introduction sequence */
  seq: number
  phrase?: Phrase
  vocab?: Vocab
  grammar?: Grammar
  exercise?: GrammarExercise
  dialogue?: Dialogue
  interview?: InterviewQ
}

// ---------- Learner data ----------
export type Mode = 'speak' | 'seehear' | 'see' | 'hear'

export type ExType =
  | 'intro'
  | 'recognize' // EN -> UK meaning (choice)
  | 'reverse' // UK -> EN (choice)
  | 'listen_choice' // audio -> UK meaning (choice)
  | 'recall_tiles' // UK -> build EN from tiles
  | 'listen_tiles' // audio -> build EN from tiles
  | 'cloze' // EN sentence with a gap (choice)
  | 'shadow' // listen and repeat (speech)
  | 'speak_translate' // UK -> say EN (speech)
  | 'grammar_intro'
  | 'grammar_choice'
  | 'grammar_order'
  | 'dialogue'
  | 'interview_read'
  | 'interview_speak'
  | 'listen' // passive listening in hear mode

export type Grade = 0 | 1 | 2 | 3

export interface SrsState {
  id: string
  phase: 'learning' | 'review'
  step: number
  ease: number
  /** interval in days (review phase) */
  ivl: number
  due: number
  reps: number
  lapses: number
  last: number
  /** first time the item was introduced */
  intro: number
}

export interface LogEvent {
  id?: number
  t: number
  type: 'session_start' | 'session_end' | 'answer' | 'listen' | 'pack' | 'note'
  sid?: string
  mode?: Mode
  item?: string
  ex?: ExType
  grade?: Grade
  /** response latency, ms */
  ms?: number
  /** 0..1 similarity for speech, share of correct answers for dialogues */
  score?: number
  /** what speech recognition heard */
  heard?: string
  /** active duration (session_end), ms */
  dur?: number
  /** number of exercises (session_end) */
  n?: number
  extra?: Record<string, unknown>
}

export interface Settings {
  sessionMinutes: number
  newPerDay: number
  slowAudio: boolean
  showTranslationInHear: boolean
  hearMinutes: number
  autoplay: boolean
}

/** What an exercise component reports back to the session. */
export interface ExResult {
  grade?: Grade
  ms: number
  score?: number
  heard?: string
  /** learner skipped (e.g. can't speak now) — no grade recorded */
  skipped?: boolean
  /** ask the session to continue in another mode */
  switchMode?: Mode
  extra?: Record<string, unknown>
}
