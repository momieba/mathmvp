import { describe, expect, it } from 'vitest'
import type { MultipartExercise } from '../schema'
import example from './examples/rabatt-und-mehrwertsteuer-teilaufgaben.json'
import { generateExercises } from './generate'
import { exerciseTemplateSchema } from './schema'

const generate = (template: unknown, options?: Parameters<typeof generateExercises>[1]) =>
  generateExercises(template, options) as MultipartExercise[]

const level = example.levels[0]!
const withLevel = (patch: Record<string, unknown>) => ({
  ...example,
  levels: [{ ...level, ...patch }],
})

describe('generateExercises – sub-tasks (multipart)', () => {
  const exercises = generate(example)

  it('produces valid multipart exercises with consecutive keys', () => {
    expect(exercises).toHaveLength(4)
    expect(exercises.every((e) => e.type === 'multipart' && e.parts.length === 3)).toBe(true)
    expect(exercises.map((e) => e.key)).toEqual([
      'prozentuale-veraenderungen-kombinieren-001',
      'prozentuale-veraenderungen-kombinieren-002',
      'prozentuale-veraenderungen-kombinieren-003',
      'prozentuale-veraenderungen-kombinieren-004',
    ])
  })

  it('uses the same sample for stem and all parts', () => {
    for (const e of exercises) {
      const [a, b] = e.parts
      if (a?.type !== 'numeric' || b?.type !== 'numeric') throw new Error('numeric parts expected')
      expect(b.answer.value).toBeCloseTo(Math.round(a.answer.value * 1.19 * 100) / 100)
      expect(e.prompt).toContain(
        `${Math.round(a.answer.value / (1 - Number(/(\d+) %/.exec(e.prompt)![1]) / 100))} €`,
      )
    }
  })

  it('takes part skills over level/template skills', () => {
    const [a, , c] = exercises[0]!.parts
    expect(a!.skills).toEqual(example.skills)
    expect(c!.skills.map((t) => t.skill)).toEqual(['rechenreihenfolge', 'dezimalzahlen-rechnen'])
  })

  it('copies points, dependsOn and followUp and renders context vars in parts', () => {
    const [a, b, c] = exercises[0]!.parts
    expect(a).toMatchObject({ points: 1 })
    expect(b).toMatchObject({ points: 2, dependsOn: [0], followUp: 'round(a * 1.19, 2)' })
    expect(c).toMatchObject({ points: 3, dependsOn: [1] })
    expect(c!.prompt).toMatch(/das Fahrrad|der Laptop/)
    expect(c!.prompt).not.toContain('{{')
  })

  it('is deterministic per seed and keeps keys stable', () => {
    expect(generate(example)).toEqual(exercises)
    expect(generate(example, { seed: 3 }).map((e) => e.key)).toEqual(exercises.map((e) => e.key))
    expect(generate(example, { startIndex: 21 })[0]!.key).toBe(
      'prozentuale-veraenderungen-kombinieren-021',
    )
  })

  it('aborts when a followUp does not reproduce the part answer', () => {
    const parts = level.parts.map((p, i) => (i === 1 ? { ...p, followUp: 'a * 1.07' } : p))
    expect(() => generate(withLevel({ parts }))).toThrow(/template followUp check failed/)
  })

  it('accepts a level with either answer/solution or parts, never both', () => {
    const single = { type: 'numeric', value: 'R', unit: '€' }
    const both = withLevel({ answer: single })
    expect(exerciseTemplateSchema.safeParse(both).success).toBe(false)
    const neither = withLevel({ parts: undefined })
    expect(exerciseTemplateSchema.safeParse(neither).success).toBe(false)
    expect(exerciseTemplateSchema.safeParse(example).success).toBe(true)
  })
})
