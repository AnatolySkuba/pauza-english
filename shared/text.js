// Text normalization and similarity for grading typed/spoken English. Shared by app and tools.

const CONTRACTIONS = [
  [/\bcan't\b/g, 'can not'], [/\bcannot\b/g, 'can not'], [/\bwon't\b/g, 'will not'], [/\bshan't\b/g, 'shall not'],
  [/\blet's\b/g, 'let us'], [/\bi'm\b/g, 'i am'], [/\b(\w+)n't\b/g, '$1 not'], [/\b(\w+)'re\b/g, '$1 are'],
  [/\b(\w+)'ve\b/g, '$1 have'], [/\b(\w+)'ll\b/g, '$1 will'], [/\b(\w+)'d\b/g, '$1 would'],
  [/\b(it|that|there|what|who|here|he|she|where|how)'s\b/g, '$1 is'],
]

// IT tokens: map written forms and what speech recognition tends to return to one canonical form.
const TECH = [
  [/\bvue(\.js|js)?\b/g, 'view'], [/\bci\s*\/\s*cd\b/g, 'ci cd'], [/\bc i c d\b/g, 'ci cd'],
  [/\ba\s*\/\s*b\b/g, 'a b'], [/\be2e\b/g, 'end to end'], [/\bend-to-end\b/g, 'end to end'],
  [/\bi18n\b/g, 'internationalization'], [/\bu i\b/g, 'ui'], [/\bq a\b/g, 'qa'], [/\ba p i\b/g, 'api'],
  [/\bapis\b/g, 'api'], [/\bmrs\b/g, 'merge requests'], [/\bmr\b/g, 'merge request'],
  [/\bprs\b/g, 'pull requests'], [/\bpr\b/g, 'pull request'], [/\bg ?rpc\b/g, 'grpc'], [/\bg r p c\b/g, 'grpc'],
  [/\btypescript\b/g, 'typescript'], [/\btype script\b/g, 'typescript'], [/\bjava script\b/g, 'javascript'],
  [/\bok\b/g, 'okay'], [/\bfront-end\b/g, 'frontend'], [/\bfront end\b/g, 'frontend'],
  [/\bback-end\b/g, 'backend'], [/\bback end\b/g, 'backend'], [/\bcode base\b/g, 'codebase'],
  [/\bfeature-flags?\b/g, (m) => m.replace('-', ' ')],
]

const NUM_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
}

function numbersToDigits(words) {
  const out = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (w in NUM_WORDS) {
      let n = NUM_WORDS[w]
      const next = words[i + 1]
      if (n >= 20 && n % 10 === 0 && next in NUM_WORDS && NUM_WORDS[next] < 10 && NUM_WORDS[next] > 0) {
        n += NUM_WORDS[next]
        i++
      }
      if (words[i + 1] === 'hundred') {
        n *= 100
        i++
      }
      out.push(String(n))
    } else out.push(w)
  }
  return out
}

/** Normalize English text to a list of comparable words. */
export function normWords(s) {
  let t = ` ${String(s || '').toLowerCase()} `
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/(\d)\s*%/g, '$1 percent')
    .replace(/%/g, ' percent')
  for (const [re, rep] of TECH) t = t.replace(re, rep)
  for (const [re, rep] of CONTRACTIONS) t = t.replace(re, rep)
  t = t.replace(/(\w)'s\b/g, '$1s').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
  return numbersToDigits(t ? t.split(' ') : [])
}

export function normText(s) {
  return normWords(s).join(' ')
}

/** Word-level edit distance + alignment of expected words (matched or not). */
export function compareWords(expected, heard) {
  const a = normWords(expected)
  const b = normWords(heard)
  const n = a.length
  const m = b.length
  const d = Array.from({ length: n + 1 }, (_, i) => {
    const row = new Array(m + 1).fill(0)
    row[0] = i
    return row
  })
  for (let j = 0; j <= m; j++) d[0][j] = j
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  // backtrack to mark matched expected words
  const matched = new Array(n).fill(false)
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1] && d[i][j] === d[i - 1][j - 1]) {
      matched[i - 1] = true
      i--
      j--
    } else if (d[i][j] === d[i - 1][j - 1] + 1) {
      i--
      j--
    } else if (d[i][j] === d[i - 1][j] + 1) i--
    else j--
  }
  const dist = d[n][m]
  const score = n === 0 && m === 0 ? 1 : Math.max(0, 1 - dist / Math.max(n, m, 1))
  return { score, dist, expected: a, heard: b, matched }
}

/** Best score of heard alternatives against the expected text and accepted variants. */
export function bestMatch(expectedList, heardList) {
  let best = { score: 0, dist: Infinity, expected: normWords(expectedList[0]), heard: [], matched: [], target: expectedList[0], heardText: '' }
  for (const e of expectedList)
    for (const h of heardList) {
      const r = compareWords(e, h)
      if (r.score > best.score) best = { ...r, target: e, heardText: h }
    }
  return best
}

/** Does the normalized text contain the normalized phrase? (key phrases coverage) */
export function containsPhrase(text, phrase) {
  const t = ` ${normText(text)} `
  const p = normText(phrase)
  return p.length > 0 && t.includes(` ${p} `)
}

/** Split English text into word tiles, keeping trailing punctuation off. */
export function tiles(s) {
  return String(s || '')
    .replace(/[.!?,;:]+(\s|$)/g, '$1')
    .split(/\s+/)
    .filter(Boolean)
}

const STOP = new Set('a an the to of in on at for and or but is are was were be been it this that with as by from we i you he she they our my your their me us them do does did have has had will would can could should not so if than then there here very just also into about over'.split(' '))

/** Pick a word to blank out for a cloze exercise (longest content word). */
export function clozeWordIndex(s) {
  const words = tiles(s)
  let best = -1
  let bestLen = 0
  words.forEach((w, i) => {
    const clean = w.toLowerCase().replace(/[^a-z']/g, '')
    const proper = i > 0 && /^[A-Z]/.test(w)
    if (!proper && !clean.includes("'") && clean.length >= 4 && !STOP.has(clean) && clean.length > bestLen) {
      best = i
      bestLen = clean.length
    }
  })
  return best
}
