// Shared between the app (src/) and Node tools (tools/): which voice reads which text,
// and how a clip file is named. Changing anything here requires regenerating audio.

/** Voice aliases → engine voices (tools/tts/generate.mjs maps them to Kokoro / macOS say). */
export const VOICES = {
  en1: { engine: 'kokoro', voice: 'af_heart', lang: 'en-US' },
  en2: { engine: 'kokoro', voice: 'am_michael', lang: 'en-US' },
  en3: { engine: 'kokoro', voice: 'bf_emma', lang: 'en-GB' },
  en4: { engine: 'kokoro', voice: 'am_fenrir', lang: 'en-US' },
  uk: { engine: 'say', voice: 'Lesya', lang: 'uk-UA' },
}

/** cyrb53 — fast 53-bit string hash (public domain). */
export function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

/** @param {string} voice alias  @param {string} text */
export function clipKey(voice, text) {
  return `${voice}_${cyrb53(voice + '|' + text.trim()).toString(36)}`
}

/** @returns {{voice:string,text:string,key:string}} */
function clip(voice, text) {
  return { voice, text: text.trim(), key: clipKey(voice, text) }
}

const spoken = (o) => o.say || o.en

/** Voices for dialogue speakers: alternate pairs between dialogues for listening variety. */
export function dialogueVoice(dialogueIndex, speaker) {
  const odd = dialogueIndex % 2 === 0
  if (speaker === 'A') return odd ? 'en2' : 'en3'
  return odd ? 'en1' : 'en4'
}

// --- Per-content clip descriptors (single source of truth) ---
export const clips = {
  phraseEn: (p) => clip('en1', spoken(p)),
  phraseEnAlt: (p) => clip('en2', spoken(p)),
  phraseUk: (p) => clip('uk', p.uk),
  vocabEn: (v) => clip('en1', v.say || v.en),
  vocabExample: (v) => clip('en2', v.example),
  vocabUk: (v) => clip('uk', v.uk),
  grammarExample: (x) => clip('en3', x.en),
  orderAnswer: (x) => clip('en1', x.answer),
  orderUk: (x) => clip('uk', x.uk),
  dialogueLine: (dIndex, l) => clip(dialogueVoice(dIndex, l.s), spoken(l)),
  interviewQ: (q) => clip('en2', q.q),
  interviewQUk: (q) => clip('uk', q.qUk),
  interviewAnswer: (q) => clip('en1', q.answer),
}

/** Every clip a unit needs (deduplicated). Used by the generator and by the app's offline prefetch. */
export function unitClips(unit) {
  const out = new Map()
  const add = (c) => c.text && out.set(c.key, c)
  for (const p of unit.phrases || []) {
    add(clips.phraseEn(p))
    add(clips.phraseEnAlt(p))
    add(clips.phraseUk(p))
  }
  for (const v of unit.vocab || []) {
    add(clips.vocabEn(v))
    add(clips.vocabExample(v))
    add(clips.vocabUk(v))
  }
  if (unit.grammar) {
    for (const x of unit.grammar.examples || []) add(clips.grammarExample(x))
    for (const x of unit.grammar.exercises || []) if (x.type === 'order') {
      add(clips.orderAnswer(x))
      add(clips.orderUk(x))
    }
  }
  ;(unit.dialogues || []).forEach((d, i) => d.lines.forEach((l) => add(clips.dialogueLine(i, l))))
  for (const q of unit.interview || []) {
    add(clips.interviewQ(q))
    add(clips.interviewQUk(q))
    add(clips.interviewAnswer(q))
  }
  return [...out.values()]
}
