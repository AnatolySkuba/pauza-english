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
    await s.evaluate(`window.pauza.importPack(${JSON.stringify(pack)})`)
    let bytes = 0
    for (let i = 0; i < present.length; i += 30) {
      const map = {}
      for (const k of present.slice(i, i + 30)) {
        const buf = readFileSync(join(audioDir, `${k}.m4a`))
        bytes += buf.length
        map[k] = buf.toString('base64')
      }
      await s.evaluate(`window.pauza.putAudio(${JSON.stringify(map)})`)
      process.stdout.write(`\r  audio ${Math.min(i + 30, present.length)}/${present.length}`)
    }
    const sum = await s.evaluate('window.pauza.summary()')
    console.log(`\n✓ pack "${pack.id}" (${pack.phrases.length} phrases, ${pack.interview.length} questions) + ${present.length}/${keys.length} clips (${(bytes / 1e6).toFixed(1)} MB) installed. Phone: ${JSON.stringify(sum)}`)
    if (present.length < keys.length) console.log('  some clips are missing — run: node tools/tts/generate.mjs --personal')
  }
} finally {
  s.close()
  if (s.opened) await closeTab(s.target.id)
}
