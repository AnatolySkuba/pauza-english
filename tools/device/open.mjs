#!/usr/bin/env node
// Open the app on the phone (production URL, or the dev preview with --local).
import { adb, ensureDevice, APP_URL } from './cdp.mjs'

ensureDevice()
const hash = process.argv.find((a) => a.startsWith('#')) || ''
adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', APP_URL + hash, 'com.android.chrome')
console.log(`opened ${APP_URL}${hash} on the phone`)
