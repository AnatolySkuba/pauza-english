# Pauza — content guide (for human and AI authors)

Pauza is a personal micro-learning PWA: English for a Ukrainian-speaking **frontend software engineer**
moving from **B1 to B2**, focused on **work in IT and job interviews** (remote, international product
companies). The learner studies in 1–5 minute breaks in four modes:

| Mode | Learner can… | Exercises built from content |
|---|---|---|
| `speak` | look, listen, speak | shadowing, say-the-translation, answer interview questions aloud |
| `seehear` | look, listen (cannot speak) | listening choice, dictation tiles, dialogue listening |
| `see` | only look (no sound) | cards, tiles, cloze, grammar, reading dialogues & model answers |
| `hear` | only listen (screen off) | audio drills: Ukrainian prompt → pause → English, dialogues, model answers |

Every piece of content is used in several modes, so **all English text must be speakable** (TTS) and
**all Ukrainian text must be a natural translation**.

## Files

- `content/course.json` — unit order and defaults. Do not edit unless asked.
- `content/units/uNN.json` — one file per unit, schema below.
- `private/personal-pack.json` — the learner's personal interview pack (same schema, `id: "me"`).
  **Never** copy anything from `private/` into `content/`.

Validate every file you write: `node tools/validate.mjs content/units/u03.json` (exit code 0 = OK;
fix all errors; warnings should be fixed unless there is a good reason).

## Unit schema (JSON)

```jsonc
{
  "id": "u03",                       // "uNN" (or "me" for the personal pack)
  "order": 3,
  "title": "Tech stack and tools",   // English title
  "titleUk": "Технології та інструменти",
  "level": "B1+",                    // "B1" | "B1+" | "B2"
  "goalsUk": [                       // 2–4 "can-do" goals in Ukrainian
    "Розповідати про свій стек і пояснювати, чому обрано ту чи іншу технологію"
  ],

  "phrases": [                       // 28–32 items — the core of spaced repetition
    {
      "id": "u03.p01",               // <unit>.pNN, two digits, sequential
      "en": "We moved from Vuex to Pinia last year.",
      "uk": "Минулого року ми перейшли з Vuex на Pinia.",
      "say": "We moved from View-ex to Pinia last year.",   // OPTIONAL: TTS-only text, see "Speakability"
      "noteUk": "move from X to Y — перейти з X на Y",       // OPTIONAL, short, Ukrainian
      "alt": ["Last year we moved from Vuex to Pinia."],     // OPTIONAL: other correct versions (for speaking/tiles grading)
      "tags": ["stack", "past-simple"]                      // OPTIONAL
    }
  ],

  "vocab": [                         // 10–14 single words or short collocations
    {
      "id": "u03.v01",
      "en": "trade-off",
      "uk": "компроміс (вибір між перевагами й недоліками)",
      "example": "Every architecture decision is a trade-off.",
      "exampleUk": "Кожне архітектурне рішення — це компроміс."
    }
  ],

  "grammar": {
    "id": "u03.g",
    "title": "Comparatives and preferences",
    "titleUk": "Порівняння та вподобання",
    "explanationUk": "Короткe пояснення українською, 120–300 слів. Дозволено: **жирний**, *курсив*, рядки-списки що починаються з \"- \", порожній рядок = новий абзац.",
    "examples": [ { "en": "Vue is easier to learn than React.", "uk": "Vue легше вивчити, ніж React." } ],  // 4–6
    "exercises": [                   // 8–12, mix both types (at least 3 of each)
      {
        "id": "u03.g01",
        "type": "choice",
        "prompt": "Vite is much ___ than Webpack for local development.",   // exactly one ___ gap
        "options": ["faster", "fast", "more fast"],                         // 3–4 options, unique
        "answer": 0,                                                        // index of the correct option
        "explanationUk": "Односкладовий прикметник: fast → faster."
      },
      {
        "id": "u03.g02",
        "type": "order",             // learner arranges word tiles
        "uk": "Я б краще використав TypeScript, ніж JavaScript.",
        "answer": "I would rather use TypeScript than JavaScript.",       // 4–14 words; tiles = words of this sentence
        "explanationUk": "would rather + інфінітив без to + than"
      }
    ]
  },

  "dialogues": [                     // exactly 2
    {
      "id": "u03.d1",
      "title": "Choosing a state manager",
      "contextUk": "Технічна співбесіда: інтерв'юер питає про досвід з менеджерами стану.",
      "speakers": { "A": "Interviewer", "B": "Candidate" },
      "lines": [                     // 10–18 lines, alternating speakers is typical
        { "s": "A", "en": "Which state management library do you prefer?", "uk": "Якій бібліотеці для керування станом ви надаєте перевагу?" }
      ],
      "questions": [                 // exactly 3 comprehension questions (English), answerable from the dialogue
        { "id": "u03.d1.q1", "q": "Why did the team switch to Pinia?", "options": ["…", "…", "…"], "answer": 1 }
      ]
    }
  ],

  "interview": [                     // 3–5 interview questions
    {
      "id": "u03.i1",
      "q": "Why did you choose Vue over React for your last project?",
      "qUk": "Чому ви обрали Vue, а не React, для останнього проєкту?",
      "tipsUk": "1–3 речення порад українською: структура відповіді, чого уникати.",
      "answer": "Model answer, 70–140 words, natural spoken style, B1+/B2…",
      "keyPhrases": ["the main reason was", "on the other hand", "in the end"],   // 3–6, each must appear in answer
      "followUps": ["What would you choose today?"]                              // OPTIONAL 1–3
    }
  ],

  "aiPractice": [                    // 1–2 role-play prompts the learner copies into a voice AI (Gemini Live / Claude / ChatGPT)
    {
      "id": "u03.ai1",
      "titleUk": "Технічна співбесіда про стек",
      "prompt": "You are a friendly senior frontend interviewer at an international product company. Interview me about my tech stack (Vue, React, TypeScript). Ask one question at a time, wait for my answer, then give short feedback on my English (grammar and vocabulary) before the next question. My level is B1, so speak clearly and not too fast. Start now."
    }
  ]
}
```

## Learner profile (use it to make content relevant — but keep public units generic)

- Frontend engineer, 3+ years, Vue 3 (Composition API, Pinia), React, TypeScript, Nx monorepo,
  Storybook, i18n, UnoCSS; testing with Vitest and Playwright (component/E2E), GitLab CI/CD, Sentry,
  Grafana; REST, gRPC, WebSockets; A/B experiments and feature flags (GrowthBook); monetization flows
  (payments, upsells, rewards), notifications, chat; product thinking and ownership; works with coding
  agents (AI-first, spec-driven development); some Node.js/NestJS/PostgreSQL; previously ran small
  businesses for ~12 years before switching to software engineering.
- Goal: pass interviews in English and work in an international (often remote) team.

**Public units (`content/units/*`) are published on a public website.** They must not contain the
learner's name, employers, company/business names, city, contacts, or exact personal metrics.
Use a generic "frontend engineer at a product company" persona with a similar profile. Personal
stories with real details belong only in `private/personal-pack.json`.

## Style rules

1. **Level**: B1 → B2. Phrases are useful *chunks* a professional actually says, not textbook
   sentences. Prefer high-frequency workplace English. Mostly 5–14 words per phrase (max 18).
2. **Modern, natural, international English** (US spelling: *optimize, behavior, analyze*). Contractions
   are fine and natural in speech (*I've, we're, didn't*). Avoid idioms that are rare or regional.
3. **Ukrainian**: natural modern Ukrainian, not a word-by-word calque. Established IT anglicisms are
   fine (фронтенд, реліз, пул-реквест/мердж-реквест, деплой, фіча, тести). **No Russian, no surzhyk.**
   Use the apostrophe ' in Ukrainian words (інтерв'ю, п'ять). First-person past tense: masculine forms
   (я працював, перейшов) — confirmed by the learner.
4. **Grammar explanations**: in Ukrainian, short, practical, with IT examples; mention the typical
   mistakes Ukrainian speakers make (e.g. *I work here since 2023* → *I've worked here since 2023*).
5. **Interview answers**: realistic, confident but humble, concrete (what *I* did, result, numbers in a
   general form like "almost by half"), 70–140 words, spoken style, at the learner's *target* level
   (B1+/B2 — not C1 vocabulary). Use the unit's phrases and grammar where natural.
6. **Dialogues**: realistic situations (interviews, stand-ups, code review, incidents, calls with a PM),
   each line 1–2 sentences, 4–22 words.
7. **Recycling**: re-use a few phrases/structures from earlier units (spiral learning), but do not
   duplicate phrase `en` texts across units.
8. **Variety of grammar inside phrases**: tag phrases that practise the unit's grammar point
   (e.g. `"tags": ["present-perfect"]`); at least 8 phrases per unit should use the unit grammar.

## Speakability (TTS) rules

English audio is generated by a neural TTS. It mispronounces some IT tokens. The generator auto-replaces
common ones (`Vue → view`, `CI/CD → C I C D`, `A/B → A B`, `E2E → end-to-end`, `i18n →
internationalization`, `UI → U I`, `QA → Q A`, `API → A P I`, `MR → merge request`, `PR → pull
request`, `gRPC → G R P C`, `Nx → N X`, `%` → `percent`). For anything else unusual, add a `say` field
with a phonetic-friendly spelling. Do not use `e.g.`, `i.e.`, `etc.`, `vs.`, `&`, `/` between words,
emoji, or parentheses in `en` texts of phrases, dialogue lines and answers — write words instead
(*for example*, *versus*, *and*, *or*).

## Personal pack (`private/personal-pack.json`) — extra rules

Same schema with `"id": "me"`, `"order": 0`, `"title": "My interview stories"`. No `grammar`, no
`dialogues` required (use `"dialogues": []`). Contents:

- `interview`: 12–18 questions with **personal** model answers based strictly on the CV facts
  (`private/cv.txt`). Never invent facts, numbers, employers, or reasons. If an answer needs a fact that
  is not in the CV (e.g. *why are you leaving*), write a neutral, safe answer and put
  `"[ADJUST]"` + what to check into `tipsUk`.
  Must include: tell me about yourself (≈60–90 s), current role, 4–6 STAR stories (achievements,
  problem solving, initiative, teamwork, failure/lesson), why this career change, strengths,
  a weakness, why remote/international team, how you use AI in development, salary expectations
  (template without numbers), questions to the interviewer, why should we hire you.
  Answers may be longer here: 80–200 words.
- `phrases`: 40–60 drillable sentences taken from those answers (each 6–18 words), so the learner can
  memorize their own story sentence by sentence. Ids `me.p01…`.
- `vocab`: 12–20 CV-specific terms (merged MRs, upsell, feature flag, flaky test, release blocker, …).
- `aiPractice`: 2 prompts for a mock interview based on the learner's CV (prompt text may include the
  CV summary — this file stays on the learner's devices).
