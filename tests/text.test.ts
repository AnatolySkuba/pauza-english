import { describe, expect, it } from 'vitest'
import { bestMatch, compareWords, containsPhrase, normWords, tiles, clozeWordIndex } from '../shared/text.js'

describe('normWords', () => {
  it('expands contractions and normalizes IT tokens', () => {
    expect(normWords("I've worked with Vue.js and CI/CD")).toEqual(['i', 'have', 'worked', 'with', 'view', 'and', 'ci', 'cd'])
    expect(normWords("We didn't ship the A/B test")).toEqual(['we', 'did', 'not', 'ship', 'the', 'a', 'b', 'test'])
  })
  it('maps number words and percentages', () => {
    expect(normWords('about twenty one percent faster')).toEqual(normWords('about 21% faster'))
    expect(normWords('three years')).toEqual(['3', 'years'])
  })
  it('treats what speech recognition returns for tech terms as equal', () => {
    expect(normWords('front-end engineer')).toEqual(normWords('frontend engineer'))
    expect(normWords('I opened an MR')).toEqual(normWords('I opened an merge request'))
  })
})

describe('compareWords', () => {
  it('scores identical text as 1', () => {
    expect(compareWords("I'm a frontend engineer.", 'i am a front end engineer').score).toBe(1)
  })
  it('marks missed words', () => {
    const r = compareWords('My main stack is Vue and TypeScript', 'my main stack is view')
    expect(r.score).toBeCloseTo(5 / 7, 5)
    expect(r.matched).toEqual([true, true, true, true, true, false, false])
  })
  it('bestMatch picks the best alternative and accepted variant', () => {
    const r = bestMatch(['We moved to Pinia last year.', 'Last year we moved to Pinia.'], ['last year we moved to pinia', 'last ear we move to penny'])
    expect(r.score).toBe(1)
    expect(r.target).toBe('Last year we moved to Pinia.')
  })
})

describe('helpers', () => {
  it('containsPhrase is punctuation/case insensitive', () => {
    expect(containsPhrase('So, the main reason was speed.', 'The main reason was')).toBe(true)
    expect(containsPhrase('the main season', 'main reason')).toBe(false)
  })
  it('tiles strip trailing punctuation', () => {
    expect(tiles('Hi, I am here.')).toEqual(['Hi', 'I', 'am', 'here'])
  })
  it('cloze avoids proper nouns and stop words', () => {
    const s = 'We moved from Vuex to Pinia because it was simpler'
    const i = clozeWordIndex(s)
    expect(tiles(s)[i]).toBe('because')
  })
})

import { mergeSegments } from '../src/speech/recognizer'
describe('mergeSegments', () => {
  it('collapses cumulative Android segments', () => {
    expect(mergeSegments(['I worked', 'I worked on payments', 'and notifications'])).toBe('I worked on payments and notifications')
    expect(mergeSegments(['so the main reason', 'main reason'])).toBe('so the main reason')
  })
})
