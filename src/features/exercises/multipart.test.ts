import { describe, expect, it } from 'vitest'
import { unknownSkillTags } from '../skills/tags'
import { followUpProblems } from './followUp'
import { buildPresentation } from './presentation'
import { exerciseSchema, partLabel, type Exercise } from './schema'

const solution = (result: string) => ({ steps: [{ math: result }], result })

const partA = {
  type: 'numeric',
  prompt: 'Berechne den reduzierten Preis.',
  answer: { value: 160, unit: '€' },
  solution: solution('200 \\cdot 0{,}8 = 160'),
  hints: ['Wie viel Prozent bleiben übrig?'],
  skills: [{ skill: 'prozentuale-veraenderung', weight: 1 }],
  points: 2,
}
const partB = {
  type: 'numeric',
  prompt: 'Berechne den Endpreis mit 19 % Mehrwertsteuer.',
  answer: { value: 190.4, tolerance: 0.005, unit: '€' },
  solution: solution('160 \\cdot 1{,}19 = 190{,}40'),
  skills: [],
  dependsOn: [0],
  followUp: 'round(a * 1.19, 2)',
}
const partC = {
  type: 'multiple_choice',
  prompt: 'Ändert sich der Endpreis, wenn man die Reihenfolge tauscht?',
  answer: { options: ['ja', 'nein'], correct: [1] },
  solution: solution('a \\cdot b = b \\cdot a'),
  skills: [],
  dependsOn: [0, 1],
}

const multipart = (overrides: Record<string, unknown> = {}) => ({
  key: 'prozente-021',
  subtopic: 'prozente',
  placements: [{ state: 'NW', schoolType: 'gymnasium', grade: 8, difficulty: 'schwer' }],
  type: 'multipart',
  prompt: 'Ein Fahrrad kostet 200 € ohne Mehrwertsteuer. Es gibt 20 % Rabatt.',
  parts: [partA, partB, partC],
  inspiration: 'test',
  ...overrides,
})
const parse = (input: unknown) => exerciseSchema.parse(input) as Exercise
const errors = (input: unknown) => {
  const r = exerciseSchema.safeParse(input)
  return r.success ? [] : r.error.issues.map((i) => i.message)
}

describe('multipart schema', () => {
  it('accepts stem + parts and defaults points to 1', () => {
    const e = parse(multipart())
    expect(e.type === 'multipart' && e.parts.map((p) => p.points)).toEqual([2, 1, 1])
  })

  it('requires 2 to 6 parts of the answerable types', () => {
    expect(errors(multipart({ parts: [partA] }))).not.toEqual([])
    expect(errors(multipart({ parts: Array(7).fill(partA) }))).not.toEqual([])
    expect(errors(multipart({ parts: [partA, { ...partC, type: 'term' }] }))).not.toEqual([])
  })

  it('rejects answer, solution, hints or skills on the stem', () => {
    for (const field of ['answer', 'solution', 'hints', 'skills'])
      expect(errors(multipart({ [field]: field === 'hints' ? ['x'] : {} }))).not.toEqual([])
  })

  it('requires skill tags per part', () => {
    const { skills: _, ...untagged } = partA
    expect(errors(multipart({ parts: [untagged, partB] }))).not.toEqual([])
  })

  it('rejects dependsOn on the same or a later part', () => {
    expect(errors(multipart({ parts: [{ ...partA, dependsOn: [0] }, partB] }))).toContain(
      'dependsOn must name earlier parts only',
    )
    expect(errors(multipart({ parts: [{ ...partA, dependsOn: [1] }, partB] }))).toContain(
      'dependsOn must name earlier parts only',
    )
  })

  it('allows followUp only on numeric parts with dependsOn', () => {
    const { dependsOn: _, ...noDeps } = partB
    expect(errors(multipart({ parts: [partA, noDeps] }))).toContain('followUp needs dependsOn')
    expect(errors(multipart({ parts: [partA, { ...partC, followUp: 'a' }] }))).toContain(
      'followUp is only allowed on numeric parts',
    )
    expect(
      errors(multipart({ parts: [partC, { ...partB, dependsOn: [0], followUp: 'a' }] })),
    ).toContain('followUp can only use numeric parts')
  })

  it('checks the multiple-choice index per part', () => {
    const bad = { ...partC, answer: { options: ['ja', 'nein'], correct: [2] } }
    expect(errors(multipart({ parts: [partA, bad] }))).toContain('correct index out of range')
  })

  it('labels parts by position', () => {
    expect([0, 1, 5].map(partLabel)).toEqual(['a', 'b', 'f'])
  })
})

describe('followUpProblems', () => {
  it('accepts a followUp that reproduces the answer from the correct earlier values', () => {
    expect(followUpProblems([parse(multipart())])).toEqual([])
  })

  it('reports a followUp that does not match the answer', () => {
    const wrong = parse(multipart({ parts: [partA, { ...partB, followUp: 'a * 1.07' }, partC] }))
    expect(followUpProblems([wrong])).toEqual([
      'prozente-021 b): followUp gives 171.2, answer is 190.4',
    ])
  })

  it('reports unknown variables instead of throwing', () => {
    const bad = parse(multipart({ parts: [partA, { ...partB, followUp: 'c * 2' }, partC] }))
    expect(followUpProblems([bad])[0]).toMatch(/^prozente-021 b\): /)
  })

  it('keeps the parser locked', () => {
    const evil = parse(
      multipart({ parts: [partA, { ...partB, followUp: 'evaluate("1")' }, partC] }),
    )
    expect(followUpProblems([evil])[0]).toMatch(/disabled/)
  })
})

describe('multipart presentation', () => {
  it('shows parts with answer UI but never answers, solutions, hints or followUp', () => {
    const p = buildPresentation(parse(multipart()))
    expect(p).toEqual({
      parts: [
        { type: 'numeric', prompt: partA.prompt, points: 2, unit: '€' },
        { type: 'numeric', prompt: partB.prompt, points: 1, dependsOn: [0], unit: '€' },
        {
          type: 'multiple_choice',
          prompt: partC.prompt,
          points: 1,
          dependsOn: [0, 1],
          options: ['ja', 'nein'],
          multi: false,
        },
      ],
    })
    const json = JSON.stringify(p)
    for (const secret of ['190.4', '160', 'followUp', 'correct', 'hints', 'Wie viel Prozent'])
      expect(json).not.toContain(secret)
  })
})

describe('unknownSkillTags with parts', () => {
  it('reports unknown tags of parts with their label', () => {
    const e = parse(
      multipart({
        parts: [partA, { ...partB, skills: [{ skill: 'tippfehler', weight: 1 }] }, partC],
      }),
    )
    expect(unknownSkillTags([e], new Set(['prozentuale-veraenderung']))).toEqual([
      'prozente-021 b): tippfehler',
    ])
  })
})
