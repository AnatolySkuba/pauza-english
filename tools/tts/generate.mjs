#!/usr/bin/env node
// Generates audio clips for Pauza content.
//   English: Kokoro-82M (kokoro-js, fp32 on CPU) — natural neural voices, offline, Apache-2.0.
//   Ukrainian: macOS `say -v Lesya`.
// Output: AAC (.m4a, mono, 40 kbps) named by shared/audio.js clipKey(voice, text).
//
// Usage:
//   node tools/tts/generate.mjs                 # public units -> public/audio (+ index.json)
//   node tools/tts/generate.mjs --personal      # private/personal-pack.json -> private/audio
//   node tools/tts/generate.mjs --only u03      # a single unit
//   node tools/tts/generate.mjs --prune         # delete public clips no unit references
//   node tools/tts/generate.mjs --shard 0/2     # split work between parallel processes
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, unlinkSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { VOICES, unitClips } from '../../shared/audio.js'

const run = promisify(execFile)
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const flag = (n) => args.includes(n)
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined)

const personal = flag('--personal')
const outDir = personal ? join(ROOT, 'private/audio') : join(ROOT, 'public/audio')
mkdirSync(outDir, { recursive: true })

// ---------- what to synthesize ----------
let units
if (personal) units = [JSON.parse(readFileSync(join(ROOT, 'private/personal-pack.json'), 'utf8'))]
else {
  const dir = join(ROOT, 'content/units')
  units = readdirSync(dir)
    .filter((f) => /^u\d\d\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
  if (opt('--only')) units = units.filter((u) => u.id === opt('--only'))
}
const all = new Map()
for (const u of units) for (const c of unitClips(u)) all.set(c.key, c)

if (flag('--prune') && !personal) {
  let n = 0
  for (const f of readdirSync(outDir)) if (f.endsWith('.m4a') && !all.has(f.slice(0, -4))) (unlinkSync(join(outDir, f)), n++)
  console.log(`pruned ${n} unused clips`)
}

let todo = [...all.values()].filter((c) => !existsSync(join(outDir, `${c.key}.m4a`)))
const shard = opt('--shard')
if (shard) {
  const [i, n] = shard.split('/').map(Number)
  todo = todo.filter((_, k) => k % n === i)
}
const en = todo.filter((c) => VOICES[c.voice].engine === 'kokoro')
const uk = todo.filter((c) => VOICES[c.voice].engine === 'say')
console.log(`${all.size} clips referenced, ${todo.length} to generate (${en.length} English, ${uk.length} Ukrainian) -> ${outDir}`)

// ---------- English text normalization for TTS ----------
const SPOKEN = [
  [/\bVue(\.js)?\b/g, 'View'], [/\bVuex\b/g, 'View ex'], [/\bVitest\b/g, 'Veetest'], [/\bVite\b/g, 'Veet'],
  [/\bPinia\b/g, 'Peenya'], [/\bCI\/CD\b/g, 'C I C D'], [/\bA\/B\b/g, 'A B'], [/\bE2E\b/g, 'end-to-end'],
  [/\bi18n\b/g, 'internationalization'], [/\bgRPC\b/g, 'G R P C'], [/\bNx\b/g, 'N X'], [/\bWebSockets\b/g, 'web sockets'],
  [/\bWebSocket\b/g, 'web socket'], [/\bGrowthBook\b/g, 'Growth Book'], [/\bUnoCSS\b/g, 'Uno C S S'], [/\bnpm\b/g, 'N P M'],
  [/\biOS\b/g, 'eye O S'], [/\bOAuth\b/g, 'O Auth'], [/\bJSON\b/g, 'Jason'], [/\bMRs\b/g, 'merge requests'], [/\bMR\b/g, 'merge request'],
  [/\bPRs\b/g, 'pull requests'], [/\bPR\b/g, 'pull request'], [/\bAPIs\b/g, 'A P Is'], [/\bKPIs\b/g, 'K P Is'], [/\bIC(\d)\b/g, 'I C $1'], [/\bSKELAR\b/g, 'Skelar'], [/\bTENTENS\b/g, 'Ten Tens'],
  [/(\d)\s?%/g, '$1 percent'], [/%/g, ' percent'], [/\s&\s/g, ' and '],
]
const KEEP_UPPER = new Set(['I', 'A', 'OK', 'REST', 'SCRUM', 'NASA', 'AND', 'OR', 'NOT'])
export function speakable(text) {
  let t = text
  for (const [re, rep] of SPOKEN) t = t.replace(re, rep)
  // spell out remaining acronyms: CDN -> C D N, QA -> Q A
  t = t.replace(/\b([A-Z]{2,5})(s?)\b/g, (m, letters, s) => (KEEP_UPPER.has(letters) ? m : letters.split('').join(' ') + (s ? "'s" : '')))
  return t
}

// ---------- engines ----------
async function toM4a(src, dst) {
  const tmp = `${dst}.tmp.m4a`
  await run('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '40000', '-c', '1', src, tmp])
  renameSync(tmp, dst)
  unlinkSync(src)
}

const tmpBase = join(tmpdir(), `pauza-tts-${process.pid}`)
mkdirSync(tmpBase, { recursive: true })

async function genUkrainian(list) {
  let i = 0
  let done = 0
  const worker = async () => {
    while (i < list.length) {
      const c = list[i++]
      const aiff = join(tmpBase, `${c.key}.aiff`)
      await run('say', ['-v', VOICES[c.voice].voice, '-r', '175', '-o', aiff, c.text])
      await toM4a(aiff, join(outDir, `${c.key}.m4a`))
      if (++done % 100 === 0) console.log(`  uk ${done}/${list.length}`)
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  console.log(`  uk done: ${done}`)
}

async function genEnglish(list) {
  if (!list.length) return
  const { KokoroTTS } = await import('kokoro-js')
  const t0 = Date.now()
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' })
  console.log(`  kokoro loaded in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  let done = 0
  let audioSec = 0
  const start = Date.now()
  for (const c of list) {
    const audio = await tts.generate(speakable(c.text), { voice: VOICES[c.voice].voice, speed: 1 })
    audioSec += audio.audio.length / audio.sampling_rate
    const wav = join(tmpBase, `${c.key}.wav`)
    await audio.save(wav)
    await toM4a(wav, join(outDir, `${c.key}.m4a`))
    if (++done % 25 === 0 || done === list.length) {
      const el = (Date.now() - start) / 1000
      console.log(`  en ${done}/${list.length} · ${(audioSec / 60).toFixed(1)} min audio · ${el.toFixed(0)}s elapsed · eta ${(((list.length - done) * el) / done / 60).toFixed(1)} min`)
    }
  }
}

await Promise.all([genUkrainian(uk), genEnglish(en)])

if (!personal) {
  const keys = readdirSync(outDir)
    .filter((f) => f.endsWith('.m4a'))
    .map((f) => f.slice(0, -4))
    .sort()
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(keys))
  console.log(`index.json: ${keys.length} clips`)
}
console.log('done')
