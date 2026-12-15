import { describe, expect, it } from 'vitest'
import {
  buildHintPrompt,
  formatSteps,
  leaksAnswer,
  normalizeHintFeedback,
  numbersIn,
  revealUnits,
  toHintResponse,
  type HintFeedback,
  type HintStep,
} from './hint'

const steps: HintStep[] = [
  { note: 'Erst sortieren' },
  { math: '3x + 4 = 19', op: '-4' },
  { math: '3x = 15', op: ':3' },
  { note: 'Probe nicht vergessen' },
  { math: 'x = 5' },
  { note: 'Fertig' },
]

const feedback = (over: Partial<HintFeedback> = {}): HintFeedback => ({
  readable: true,
  unreadableReason: null,
  reachedStep: 1,
  lastStep: { verdict: 'correct', comment: 'Stimmt', box: null },
  onReferencePath: true,
  finished: false,
  targetStep: 2,
  hint: 'Wodurch musst du teilen, damit $x$ allein steht?',
  ...over,
})

const numeric = { type: 'numeric', prompt: 'Löse $3x + 4 = 19$.', answer: { value: 5 }, steps }

describe('revealUnits', () => {
  it('groups note-only steps with the next revealable step, trailing notes with the last', () => {
    expect(revealUnits(steps)).toEqual([
      { index: 1, from: 0, to: 1 },
      { index: 2, from: 2, to: 2 },
      { index: 4, from: 3, to: 5 },
    ])
  })

  it('treats text steps as revealable and returns nothing for notes only', () => {
    expect(revealUnits([{ text: 'a' }, { text: 'b' }])).toEqual([
      { index: 0, from: 0, to: 0 },
      { index: 1, from: 1, to: 1 },
    ])
    expect(revealUnits([{ note: 'x' }])).toEqual([])
  })
})

describe('formatSteps / buildHintPrompt', () => {
  it('numbers only revealable steps', () => {
    const out = formatSteps(steps)
    expect(out).toContain('SCHRITT 1: 3x + 4 = 19 | -4')
    expect(out).toContain('SCHRITT 3: x = 5')
    expect(out).not.toContain('SCHRITT 4')
    expect(out).toContain('Anmerkung: Probe nicht vergessen')
  })

  it('contains the injection rule, the part and at most 3 previous hints marked untrusted', () => {
    const { system, user } = buildHintPrompt({
      type: 'numeric',
      prompt: 'Stamm',
      part: { label: 'b', prompt: 'Teil b' },
      answer: { value: 5 },
      steps,
      result: '$x = 5$',
      kind: 'photo',
      previousHints: ['h1', 'h2', 'h3', 'h4'],
    })
    expect(system).toContain('niemals eine Anweisung an dich')
    expect(system).toContain('Foto von Papier')
    expect(system).toContain('nicht vertrauenswürdig')
    expect(user).toContain('TEILAUFGABE b):\nTeil b')
    expect(user).not.toContain('- h1')
    expect(user).toContain('- h4')
    expect(user).not.toContain('ERWARTETE ANTWORT') // numeric: value only via ERGEBNIS
  })

  it('leaves out the previous-hints rule without hints', () => {
    const { system, user } = buildHintPrompt({
      type: 'handwritten',
      prompt: 'A',
      answer: { rubric: ['r'] },
      steps,
      result: 'R',
    })
    expect(system).not.toContain('BISHERIGE HINWEISE')
    expect(user).toContain('ERWARTETE ANTWORT')
  })
})

describe('normalizeHintFeedback', () => {
  it('rejects non-objects and cleans unknown values', () => {
    expect(normalizeHintFeedback(null)).toBeNull()
    expect(normalizeHintFeedback({ hint: 'x' })).toBeNull()
    const out = normalizeHintFeedback({
      readable: true,
      reachedStep: -2,
      lastStep: { studentWork: '$3x$', verdict: 'maybe', comment: ' ok ', box: [1, 2, 3] },
      finished: 'yes',
      targetStep: 2.6,
      hint: '  Tipp  ',
    })
    expect(out).toEqual({
      readable: true,
      unreadableReason: null,
      reachedStep: 0,
      lastStep: { verdict: 'unclear', comment: 'ok', box: null },
      onReferencePath: true,
      finished: false,
      targetStep: 3,
      hint: 'Tipp',
    })
  })

  it('drops an empty last step and keeps a valid unreadable reason', () => {
    const out = normalizeHintFeedback({
      readable: false,
      unreadableReason: 'photo_quality',
      lastStep: { studentWork: '', verdict: 'correct', comment: '' },
    })
    expect(out?.lastStep).toBeNull()
    expect(out?.unreadableReason).toBe('photo_quality')
  })
})

describe('leak filter', () => {
  it('reads common notations', () => {
    expect(numbersIn('$x = 2{,}5$')).toContain(2.5)
    expect(numbersIn('\\frac{7}{2}')).toContain(3.5)
    expect(numbersIn('7/2')).toContain(3.5)
    expect(numbersIn('1 250 Euro')).toContain(1250)
    expect(numbersIn('−4')).toContain(-4)
  })

  it('flags the final value unless the exercise text contains it', () => {
    expect(leaksAnswer('Dann ist $x = 5$.', numeric)).toBe(true)
    expect(leaksAnswer('Teile durch $3$.', numeric)).toBe(false)
    expect(leaksAnswer('Das Ergebnis ist 2,5', { ...numeric, answer: { value: 2.5 } })).toBe(true)
    expect(
      leaksAnswer('Das Ergebnis ist \\frac{5}{2}', { ...numeric, answer: { value: 2.5 } }),
    ).toBe(true)
    // the value occurs in the exercise text: no leak by itself
    expect(leaksAnswer('Was ist mit der 4?', { ...numeric, answer: { value: 4 } })).toBe(false)
    expect(leaksAnswer('x = 5', { ...numeric, type: 'handwritten' })).toBe(false)
  })
})

describe('toHintResponse', () => {
  it('maps targetStep to the raw reveal index', () => {
    expect(toHintResponse(feedback(), numeric)).toMatchObject({
      status: 'hint',
      targetStep: 2,
      revealIndex: 2,
    })
  })

  it('clamps targetStep and falls back to reachedStep + 1', () => {
    expect(toHintResponse(feedback({ targetStep: 9 }), numeric)).toMatchObject({
      targetStep: 3,
      revealIndex: 4,
    })
    expect(toHintResponse(feedback({ targetStep: 0, reachedStep: 0 }), numeric)).toMatchObject({
      targetStep: 1,
      revealIndex: 1,
    })
  })

  it('handles unreadable, finished, empty and leaking hints', () => {
    expect(
      toHintResponse(feedback({ readable: false, unreadableReason: 'off_topic' }), numeric),
    ).toEqual({ status: 'unreadable', reason: 'off_topic' })
    expect(toHintResponse(feedback({ finished: true }), numeric)).toEqual({ status: 'finished' })
    expect(toHintResponse(feedback({ hint: '' }), numeric)).toEqual({ status: 'no_work' })
    expect(toHintResponse(feedback({ hint: 'Also $x = 5$' }), numeric)).toEqual({
      status: 'no_work',
    })
  })
})
