#!/usr/bin/env node
// Push private content to the phone over USB (never deployed to the public site).
//   npm run device:push                       # private/personal-pack.json + its audio (private/audio)
//   npm run device:push -- --pack private/remedial-2027-01.json
//   npm run device:push -- --plan content/plan.json   # apply a plan locally before deploying it
//   npm run device:push -- --plan-reset              # drop the local plan override
//   npm run device:push -- --remove me
//   add --local to target the dev preview (adb reverse) instead of the deployed app
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ROOT, appSession, closeTab } from './cdp.mjs'
import { unitClips } from '../../shared/audio.js'

const args = process.argv.slice(2)
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined)

const s = await appSession()
try {
  if (args.includes('--remove')) {
    console.log(await s.evaluate(`window.pauza.removePack(${JSON.stringify(opt('--remove'))})`))
  } else if (args.includes('--plan-reset')) {
    console.log(await s.evaluate('window.pauza.setPlanOverride(null).then(r => r.plan.updated)'))
  } else if (opt('--plan')) {
    const plan = JSON.parse(readFileSync(resolve(opt('--plan')), 'utf8'))
    const r = await s.evaluate(`window.pauza.setPlanOverride(${JSON.stringify(plan)}).then(r => r.plan)`)
    console.log(`✓ plan override applied on the phone: updated ${r.updated}, newPerDay ${r.newPerDay}, focus ${r.focus.length}, suspend ${r.suspend.length}`)
  } else {
    const file = resolve(opt('--pack') || join(ROOT, 'private/personal-pack.json'))
    const pack = JSON.parse(readFileSync(file, 'utf8'))
    const audioDir = join(ROOT, 'private/audio')
    const keys = unitClips(pack).map((c) => c.key)
    const present = keys.filter((k) => existsSync(join(audioDir, `${k}.m4a`)))
    // Limit the encoded CDP expression, including base64 expansion and JSON overhead.
    const maxBytes = 1_500_000
    let batch = {}
    let size = 128
    let sent = 0
    let bytes = 0
    async function flush() {
      if (size === 128) return
      const result = await s.evaluate(`window.pauza.putAudio(${JSON.stringify(batch)})`)
      if (!result?.ok || result.added !== Object.keys(batch).length) throw new Error('Audio batch not acknowledged')
      sent += result.added
      process.stdout.write(`\r  audio ${sent}/${present.length}`)
      batch = {}
      size = 128
    }
    for (const key of present) {
      const buf = readFileSync(join(audioDir, `${key}.m4a`))
      const encoded = buf.toString('base64')
      const length = Buffer.byteLength(JSON.stringify(key)) + encoded.length + 4
      if (!buf.length || length + 128 > maxBytes) throw new Error(`Empty or oversized audio clip: ${key}`)
      if (size + length > maxBytes) await flush()
      batch[key] = encoded
      size += length
      bytes += buf.length
    }
    await flush()
    const missing = await s.evaluate(`window.pauza.missingAudio(${JSON.stringify(keys)})`)
    if (missing.length) throw new Error(`${missing.length} clips missing on device. Generate the audio before installing the pack.`)
    const installed = await s.evaluate(`window.pauza.importPack(${JSON.stringify(pack)})`)
    if (!installed?.ok || installed.id !== pack.id) throw new Error('Pack installation not acknowledged')
    const sum = await s.evaluate('window.pauza.summary()')
    console.log(`\n✓ pack "${pack.id}" (${pack.phrases.length} phrases, ${pack.interview?.length ?? 0} questions) + ${keys.length} clips (${(bytes / 1e6).toFixed(1)} MB) installed. Phone: ${JSON.stringify(sum)}`)
  }
} finally {
  s.close()
  if (s.opened) await closeTab(s.target.id)
}
