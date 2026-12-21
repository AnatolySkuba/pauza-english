#!/usr/bin/env node
// Validates Pauza content files against docs/CONTENT_GUIDE.md.
// Usage: node tools/validate.mjs [file ...]      (default: all content/units/*.json)
//        node tools/validate.mjs --all            (units + private/personal-pack.json if present)
// Exit code 1 when any file has errors.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UNITS_DIR = join(ROOT, "content/units");
const PERSONAL = join(ROOT, "private/personal-pack.json");

const args = process.argv.slice(2);
let files = args.filter((a) => !a.startsWith("--"));
if (!files.length) {
  files = readdirSync(UNITS_DIR).filter((f) => /^u\d\d\.json$/.test(f)).sort().map((f) => join(UNITS_DIR, f));
  if (args.includes("--all") && existsSync(PERSONAL)) files.push(PERSONAL);
}

const CYR = /[Ѐ-ӿ]/;
const RUSSIAN_ONLY = /[ыэъёЫЭЪЁ]/;
const EMOJI = /\p{Extended_Pictographic}/u;
const PERSONAL_MARKERS = [/skuba/i, /anatol/i, /tentens/i, /skelar/i, /photomir/i, /levenya/i, /mukachevo/i, /paradev/i, /@[a-z0-9-]+\.[a-z]/i, /\+?\d[\d\s-]{9,}\d/, /linkedin\.com/i, /t\.me\//i, /github\.com\//i];
const ALLOWED_SLASH = /\b(CI\/CD|A\/B|I\/O|UI\/UX)\b/g;

const words = (s) => (s || "").trim().split(/\s+/).filter(Boolean).length;
const norm = (s) => (s || "").toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

function checkFile(file, globalIds, globalPhrases) {
  const errors = [];
  const warns = [];
  const E = (path, msg) => errors.push(`${path}: ${msg}`);
  const W = (path, msg) => warns.push(`${path}: ${msg}`);
  let u;
  try {
    u = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { errors: [`cannot parse JSON: ${e.message}`], warns, unit: null };
  }
  const personal = u.id === "me";
  const pre = u.id;
  const range = (path, n, min, max, soft = false) => {
    if (n < min || n > max) (soft ? W : E)(path, `count ${n} outside ${min}–${max}`);
  };
  const str = (path, v, { cyr = false, min = 1 } = {}) => {
    if (typeof v !== "string" || v.trim().length < min) return E(path, "missing or empty string"), false;
    if (cyr && !CYR.test(v)) E(path, "expected Ukrainian text");
    if (cyr && RUSSIAN_ONLY.test(v)) E(path, `contains Russian-only letters: "${v.match(RUSSIAN_ONLY)[0]}"`);
    if (!cyr && CYR.test(v)) E(path, "English field contains Cyrillic");
    return true;
  };
  const speakable = (path, v) => {
    if (typeof v !== "string") return;
    if (/\b(e\.g\.|i\.e\.|etc\.|vs\.)/i.test(v)) E(path, `avoid abbreviations (e.g./i.e./etc./vs.): "${v}"`);
    if (/[&()\[\]{}<>#*_~|]/.test(v)) E(path, `avoid symbols & ( ) [ ] # * _ in speakable text: "${v}"`);
    if (EMOJI.test(v)) E(path, "emoji in speakable text");
    if (/\S\/\S/.test(v.replace(ALLOWED_SLASH, ""))) W(path, `slash between words — write "or"/"and" or add "say": "${v}"`);
  };
  const id = (path, v, re) => {
    if (typeof v !== "string" || !re.test(v)) return E(path, `bad id "${v}" (expected ${re})`);
    if (globalIds.has(v)) E(path, `duplicate id "${v}" (also in ${globalIds.get(v)})`);
    globalIds.set(v, basename(file));
  };
  const personalCheck = (path, v) => {
    if (personal || typeof v !== "string") return;
    for (const re of PERSONAL_MARKERS) if (re.test(v)) E(path, `public unit must not contain personal identifiers (${re}): "${v}"`);
  };

  // header
  if (!personal && !/^u\d\d$/.test(u.id || "")) E("id", `expected "uNN", got "${u.id}"`);
  if (!personal && basename(file) !== `${u.id}.json`) E("id", `file name must be ${u.id}.json`);
  if (typeof u.order !== "number") E("order", "must be a number");
  str("title", u.title);
  str("titleUk", u.titleUk, { cyr: true });
  if (!["B1", "B1+", "B2"].includes(u.level)) E("level", `must be B1, B1+ or B2`);
  if (!Array.isArray(u.goalsUk)) E("goalsUk", "must be an array");
  else {
    range("goalsUk", u.goalsUk.length, 2, 4);
    u.goalsUk.forEach((g, i) => str(`goalsUk[${i}]`, g, { cyr: true }));
  }

  // phrases
  const phrases = Array.isArray(u.phrases) ? u.phrases : (E("phrases", "must be an array"), []);
  personal ? range("phrases", phrases.length, 40, 60) : range("phrases", phrases.length, 28, 32);
  let tagged = 0;
  phrases.forEach((p, i) => {
    const path = `phrases[${i}]`;
    id(`${path}.id`, p.id, new RegExp(`^${pre}\\.p\\d{2}$`));
    if (str(`${path}.en`, p.en)) {
      const n = words(p.en);
      if (n > 22) E(`${path}.en`, `${n} words — too long for a drill (max 22)`);
      else if (n > 18) W(`${path}.en`, `${n} words — aim for ≤ 18`);
      if (n < 2) W(`${path}.en`, "very short phrase — consider moving to vocab");
      speakable(`${path}.en`, p.en);
      personalCheck(`${path}.en`, p.en);
      const k = norm(p.en);
      if (globalPhrases.has(k)) E(`${path}.en`, `duplicate phrase text (also in ${globalPhrases.get(k)})`);
      globalPhrases.set(k, `${basename(file)} ${p.id}`);
    }
    str(`${path}.uk`, p.uk, { cyr: true });
    personalCheck(`${path}.uk`, p.uk);
    if (p.say !== undefined) str(`${path}.say`, p.say);
    if (p.noteUk !== undefined) str(`${path}.noteUk`, p.noteUk, { cyr: true });
    if (p.alt !== undefined) (Array.isArray(p.alt) ? p.alt.forEach((a, j) => str(`${path}.alt[${j}]`, a)) : E(`${path}.alt`, "must be an array"));
    if (Array.isArray(p.tags) && p.tags.length) tagged++;
  });
  if (!personal && tagged < 8) W("phrases", `only ${tagged} phrases have tags — tag at least 8 that practise the unit grammar`);

  // vocab
  const vocab = Array.isArray(u.vocab) ? u.vocab : (E("vocab", "must be an array"), []);
  personal ? range("vocab", vocab.length, 12, 20) : range("vocab", vocab.length, 10, 14);
  vocab.forEach((v, i) => {
    const path = `vocab[${i}]`;
    id(`${path}.id`, v.id, new RegExp(`^${pre}\\.v\\d{2}$`));
    if (str(`${path}.en`, v.en)) personalCheck(`${path}.en`, v.en);
    str(`${path}.uk`, v.uk, { cyr: true });
    if (str(`${path}.example`, v.example)) {
      speakable(`${path}.example`, v.example);
      personalCheck(`${path}.example`, v.example);
    }
    str(`${path}.exampleUk`, v.exampleUk, { cyr: true });
    if (v.say !== undefined) str(`${path}.say`, v.say);
  });

  // grammar
  if (!personal || u.grammar) {
    const g = u.grammar;
    if (!g || typeof g !== "object") E("grammar", "missing");
    else {
      if (g.id !== `${pre}.g`) E("grammar.id", `must be "${pre}.g"`);
      else globalIds.set(g.id, basename(file));
      str("grammar.title", g.title);
      str("grammar.titleUk", g.titleUk, { cyr: true });
      if (str("grammar.explanationUk", g.explanationUk, { cyr: true })) {
        const n = words(g.explanationUk);
        if (n < 80 || n > 360) W("grammar.explanationUk", `${n} words — aim for 120–300`);
      }
      const ex = Array.isArray(g.examples) ? g.examples : (E("grammar.examples", "must be an array"), []);
      range("grammar.examples", ex.length, 4, 6);
      ex.forEach((x, i) => {
        if (str(`grammar.examples[${i}].en`, x.en)) speakable(`grammar.examples[${i}].en`, x.en);
        str(`grammar.examples[${i}].uk`, x.uk, { cyr: true });
      });
      const exs = Array.isArray(g.exercises) ? g.exercises : (E("grammar.exercises", "must be an array"), []);
      range("grammar.exercises", exs.length, 8, 12);
      const types = { choice: 0, order: 0 };
      exs.forEach((x, i) => {
        const path = `grammar.exercises[${i}]`;
        id(`${path}.id`, x.id, new RegExp(`^${pre}\\.g\\d{2}$`));
        if (x.type === "choice") {
          types.choice++;
          if (str(`${path}.prompt`, x.prompt) && (x.prompt.match(/___/g) || []).length !== 1) E(`${path}.prompt`, 'must contain exactly one "___"');
          personalCheck(`${path}.prompt`, x.prompt);
          if (!Array.isArray(x.options) || x.options.length < 3 || x.options.length > 4) E(`${path}.options`, "need 3–4 options");
          else {
            if (new Set(x.options.map(norm)).size !== x.options.length) E(`${path}.options`, "options must be unique");
            x.options.forEach((o, j) => str(`${path}.options[${j}]`, o));
            if (!Number.isInteger(x.answer) || x.answer < 0 || x.answer >= x.options.length) E(`${path}.answer`, "invalid option index");
          }
          str(`${path}.explanationUk`, x.explanationUk, { cyr: true });
        } else if (x.type === "order") {
          types.order++;
          str(`${path}.uk`, x.uk, { cyr: true });
          if (str(`${path}.answer`, x.answer)) {
            const n = words(x.answer);
            if (n < 4 || n > 14) E(`${path}.answer`, `${n} words — order exercises need 4–14 words`);
            speakable(`${path}.answer`, x.answer);
            personalCheck(`${path}.answer`, x.answer);
          }
          if (x.explanationUk !== undefined) str(`${path}.explanationUk`, x.explanationUk, { cyr: true });
        } else E(`${path}.type`, `unknown type "${x.type}" (choice | order)`);
      });
      if (exs.length && (types.choice < 3 || types.order < 3)) E("grammar.exercises", `need at least 3 of each type (choice ${types.choice}, order ${types.order})`);
    }
  }

  // dialogues
  const dialogues = Array.isArray(u.dialogues) ? u.dialogues : (E("dialogues", "must be an array"), []);
  if (!personal && dialogues.length !== 2) E("dialogues", `need exactly 2, got ${dialogues.length}`);
  dialogues.forEach((d, i) => {
    const path = `dialogues[${i}]`;
    id(`${path}.id`, d.id, new RegExp(`^${pre}\\.d\\d$`));
    str(`${path}.title`, d.title);
    str(`${path}.contextUk`, d.contextUk, { cyr: true });
    const sp = d.speakers || {};
    if (!sp.A || !sp.B) E(`${path}.speakers`, "need A and B");
    const lines = Array.isArray(d.lines) ? d.lines : (E(`${path}.lines`, "must be an array"), []);
    range(`${path}.lines`, lines.length, 10, 18);
    lines.forEach((l, j) => {
      const lp = `${path}.lines[${j}]`;
      if (!["A", "B"].includes(l.s)) E(`${lp}.s`, 'must be "A" or "B"');
      if (str(`${lp}.en`, l.en)) {
        const n = words(l.en);
        if (n > 30) E(`${lp}.en`, `${n} words — too long (aim 4–22)`);
        else if (n > 24) W(`${lp}.en`, `${n} words — aim for ≤ 22`);
        speakable(`${lp}.en`, l.en);
        personalCheck(`${lp}.en`, l.en);
      }
      str(`${lp}.uk`, l.uk, { cyr: true });
      if (l.say !== undefined) str(`${lp}.say`, l.say);
    });
    const qs = Array.isArray(d.questions) ? d.questions : (E(`${path}.questions`, "must be an array"), []);
    if (qs.length !== 3) E(`${path}.questions`, `need exactly 3, got ${qs.length}`);
    qs.forEach((q, j) => {
      const qp = `${path}.questions[${j}]`;
      id(`${qp}.id`, q.id, new RegExp(`^${pre}\\.d\\d\\.q\\d$`));
      str(`${qp}.q`, q.q);
      if (!Array.isArray(q.options) || q.options.length < 3 || q.options.length > 4) E(`${qp}.options`, "need 3–4 options");
      else {
        q.options.forEach((o, k) => str(`${qp}.options[${k}]`, o));
        if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) E(`${qp}.answer`, "invalid option index");
      }
    });
  });

  // interview
  const iv = Array.isArray(u.interview) ? u.interview : (E("interview", "must be an array"), []);
  personal ? range("interview", iv.length, 12, 18) : range("interview", iv.length, 3, 5);
  iv.forEach((q, i) => {
    const path = `interview[${i}]`;
    id(`${path}.id`, q.id, new RegExp(`^${pre}\\.i\\d{1,2}$`));
    if (str(`${path}.q`, q.q)) speakable(`${path}.q`, q.q);
    str(`${path}.qUk`, q.qUk, { cyr: true });
    str(`${path}.tipsUk`, q.tipsUk, { cyr: true });
    if (str(`${path}.answer`, q.answer)) {
      const n = words(q.answer);
      const [lo, hi] = personal ? [60, 220] : [60, 160];
      const [slo, shi] = personal ? [80, 200] : [70, 140];
      if (n < lo || n > hi) E(`${path}.answer`, `${n} words (allowed ${lo}–${hi}, aim ${slo}–${shi})`);
      else if (n < slo || n > shi) W(`${path}.answer`, `${n} words — aim for ${slo}–${shi}`);
      speakable(`${path}.answer`, q.answer);
      personalCheck(`${path}.answer`, q.answer);
    }
    if (!Array.isArray(q.keyPhrases) || q.keyPhrases.length < 3 || q.keyPhrases.length > 6) E(`${path}.keyPhrases`, "need 3–6 key phrases");
    else q.keyPhrases.forEach((k, j) => {
      if (str(`${path}.keyPhrases[${j}]`, k) && !norm(q.answer).includes(norm(k))) E(`${path}.keyPhrases[${j}]`, `"${k}" does not appear in the answer`);
    });
    if (q.followUps !== undefined) (Array.isArray(q.followUps) ? q.followUps.forEach((f, j) => str(`${path}.followUps[${j}]`, f)) : E(`${path}.followUps`, "must be an array"));
  });

  // aiPractice
  const ai = Array.isArray(u.aiPractice) ? u.aiPractice : [];
  personal ? range("aiPractice", ai.length, 2, 2) : range("aiPractice", ai.length, 1, 2);
  ai.forEach((a, i) => {
    id(`aiPractice[${i}].id`, a.id, new RegExp(`^${pre}\\.ai\\d$`));
    str(`aiPractice[${i}].titleUk`, a.titleUk, { cyr: true });
    if (str(`aiPractice[${i}].prompt`, a.prompt, { min: 80 })) personalCheck(`aiPractice[${i}].prompt`, a.prompt);
  });

  return { errors, warns, unit: u };
}

// Load all public units first so cross-unit duplicates are detected even when validating one file.
const globalIds = new Map();
const globalPhrases = new Map();
const targetSet = new Set(files.map((f) => resolve(f)));
for (const f of readdirSync(UNITS_DIR).filter((x) => /^u\d\d\.json$/.test(x)).sort()) {
  const full = join(UNITS_DIR, f);
  if (targetSet.has(full)) continue;
  try {
    const u = JSON.parse(readFileSync(full, "utf8"));
    for (const p of u.phrases || []) { if (p.id) globalIds.set(p.id, f); if (p.en) globalPhrases.set(norm(p.en), `${f} ${p.id}`); }
    for (const v of u.vocab || []) if (v.id) globalIds.set(v.id, f);
  } catch { /* reported when validated itself */ }
}

let failed = 0;
for (const f of files) {
  const { errors, warns, unit } = checkFile(f, globalIds, globalPhrases);
  const label = basename(f);
  const stats = unit ? ` — ${unit.phrases?.length ?? 0} phrases, ${unit.vocab?.length ?? 0} vocab, ${unit.grammar?.exercises?.length ?? 0} grammar ex., ${unit.dialogues?.length ?? 0} dialogues, ${unit.interview?.length ?? 0} interview Qs` : "";
  if (errors.length) failed++;
  console.log(`${errors.length ? "✗" : "✓"} ${label}${stats}${errors.length ? ` — ${errors.length} error(s)` : ""}${warns.length ? `, ${warns.length} warning(s)` : ""}`);
  for (const e of errors) console.log(`   ERROR ${e}`);
  for (const w of warns) console.log(`   warn  ${w}`);
}
process.exit(failed ? 1 : 0);
