import { exerciseDraftFileSchema, exerciseSchema } from './schema'

const base = {
  key: 'pythagoras-hypotenuse-berechnen-001',
  subtopic: 'pythagoras-hypotenuse-berechnen',
  placements: [{ state: 'NW', schoolType: 'gymnasium', grade: 9, difficulty: 'leicht' }],
  prompt: 'Ein rechtwinkliges Dreieck hat die Katheten $a = 3$ cm und $b = 4$ cm. Berechne $c$.',
  solution: {
    steps: [{ text: '$c = \\sqrt{a^2 + b^2} = \\sqrt{9 + 16} = 5$' }],
    result: '$c = 5$ cm',
  },
  inspiration: 'Standard-Einstiegsaufgabe zum Satz des Pythagoras; eigene Zahlen und Formulierung.',
  skills: [],
}

describe('exerciseSchema', () => {
  it('accepts a numeric exercise and applies default tolerance', () => {
    const parsed = exerciseSchema.parse({
      ...base,
      type: 'numeric',
      answer: { value: 5, unit: 'cm' },
    })
    expect(parsed.type === 'numeric' && parsed.answer.tolerance).toBe(0)
  })

  it('rejects multiple choice with out-of-range correct index', () => {
    const result = exerciseSchema.safeParse({
      ...base,
      type: 'multiple_choice',
      answer: { options: ['5 cm', '7 cm'], correct: [2] },
    })
    expect(result.success).toBe(false)
  })

  it('rejects cloze when gap markers and gaps differ', () => {
    const result = exerciseSchema.safeParse({
      ...base,
      prompt: 'Es gilt $c^2 = $ {{1}} $+$ {{2}}.',
      type: 'cloze',
      answer: { gaps: [{ accepted: ['a^2'] }] },
    })
    expect(result.success).toBe(false)
  })

  it('rejects duplicate placements', () => {
    const result = exerciseSchema.safeParse({
      ...base,
      placements: [base.placements[0], { ...base.placements[0], difficulty: 'schwer' }],
      type: 'numeric',
      answer: { value: 5 },
    })
    expect(result.success).toBe(false)
  })

  it('rejects answer shape that does not match the type', () => {
    const result = exerciseSchema.safeParse({ ...base, type: 'term', answer: { value: 5 } })
    expect(result.success).toBe(false)
  })
})

describe('exerciseDraftFileSchema', () => {
  it('rejects duplicate keys within a file', () => {
    const ex = { ...base, type: 'numeric', answer: { value: 5 } }
    expect(exerciseDraftFileSchema.safeParse({ exercises: [ex, ex] }).success).toBe(false)
  })
})

describe('solution steps', () => {
  const withSteps = (steps: unknown[]) =>
    exerciseSchema.safeParse({
      ...base,
      type: 'numeric',
      answer: { value: 5 },
      solution: { steps, result: '$x = 5$' },
    })

  it('accepts free-text, blackboard and note-only steps in one list', () => {
    expect(
      withSteps([
        { note: 'Gesucht ist die Nullstelle.' },
        { math: '3x - 9 = 0', op: '+9', note: 'Du addierst 9.' },
        { math: 'x = 3' },
        { text: 'Probe: $3 \\cdot 3 - 9 = 0$' },
      ]).success,
    ).toBe(true)
  })

  it('rejects empty fields, unknown fields and steps without math/note/text', () => {
    expect(withSteps([{ math: '' }]).success).toBe(false)
    expect(withSteps([{ math: 'x = 1', op: '' }]).success).toBe(false)
    expect(withSteps([{ math: 'x = 1', operator: '+1' }]).success).toBe(false)
    expect(withSteps([{ op: '+1' }]).success).toBe(false)
    expect(withSteps([{ note: 'a'.repeat(601) }]).success).toBe(false)
  })
})

describe('exerciseSchema – skill tags', () => {
  const numeric = { ...base, type: 'numeric', answer: { value: 5 } }
  const tag = (skill: string, weight: number) => ({ skill, weight })

  it('accepts tags and an explicit empty list, rejects a missing field', () => {
    expect(
      exerciseSchema.safeParse({ ...numeric, skills: [tag('bruchrechnung', 0.5)] }).success,
    ).toBe(true)
    expect(exerciseSchema.safeParse({ ...numeric, skills: [] }).success).toBe(true)
    const { skills: _omit, ...untagged } = numeric
    expect(exerciseSchema.safeParse(untagged).success).toBe(false)
  })

  it('accepts only the weights 1, 0.5 and 0.25', () => {
    for (const w of [1, 0.5, 0.25])
      expect(exerciseSchema.safeParse({ ...numeric, skills: [tag('wurzeln', w)] }).success).toBe(
        true,
      )
    for (const w of [0, 0.3, 0.75, 2])
      expect(exerciseSchema.safeParse({ ...numeric, skills: [tag('wurzeln', w)] }).success).toBe(
        false,
      )
  })

  it('allows at most 4 tags and each skill only once', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((s) => tag(`skill-${s}`, 1))
    expect(exerciseSchema.safeParse({ ...numeric, skills: five.slice(0, 4) }).success).toBe(true)
    expect(exerciseSchema.safeParse({ ...numeric, skills: five }).success).toBe(false)
    expect(
      exerciseSchema.safeParse({ ...numeric, skills: [tag('wurzeln', 1), tag('wurzeln', 0.5)] })
        .success,
    ).toBe(false)
  })

  it('rejects slugs that are not kebab-case', () => {
    expect(
      exerciseSchema.safeParse({ ...numeric, skills: [tag('Wurzeln ziehen', 1)] }).success,
    ).toBe(false)
  })
})
