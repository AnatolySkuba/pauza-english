# Pauza — notes for coding agents

Personal English-learning PWA (Vue 3 + TypeScript + Vite + vite-plugin-pwa), deployed to GitHub Pages.
Learner: Ukrainian-speaking frontend engineer, B1 → B2, goal: IT work and job interviews.
UI language: Ukrainian. Content language: English with Ukrainian translations.

## Layout
- `content/` — public course: `course.json` (unit outline), `units/uNN.json`, `plan.json` (pacing/focus).
  Schema + style: `docs/CONTENT_GUIDE.md`. Validate with `npm run validate`.
- `private/` (gitignored) — `personal-pack.json` (CV-based interview answers), `cv.txt`, `audio/`.
  Never copy private content into `content/` or commit it. It reaches the phone only via `npm run device:push`.
- `data/`, `reports/` (gitignored) — pulled progress and analysis reports.
- `shared/*.js` — logic shared by app and Node tools (audio clip keys, text matching, stats).
- `src/engine/` — SRS (`srs.ts`) and session composer (`session.ts`); `src/db/` — IndexedDB + state;
  `src/views`, `src/components/ex` — screens and exercise components; `src/bridge.ts` — `window.pauza` API used over USB.
- `tools/` — `validate.mjs`, `analyze.mjs`, `tts/generate.mjs` (own package.json, Kokoro TTS),
  `device/*.mjs` (adb + Chrome DevTools Protocol), `e2e/smoke.mjs` (headless Chrome smoke test), `make-icons.mjs`.

## Rules
- Never change ids of existing content items (SRS history depends on them). New text → new id.
- Every English text must be speakable (see guide); after content changes run `npm run tts` and commit `public/audio`.
- Keep `public/audio/index.json` in sync (the generator rewrites it).
- Before committing: `npm run validate && npm test && npm run build`.
- The learner's progress analysis + lesson adjustment procedure: `docs/WORKFLOW.md`.
- Ukrainian first-person past tense in translations uses masculine forms (confirmed by the learner) — keep them in new content.
