import { describe, expect, it } from 'vitest'
import { skillKey, type SkillState } from '@/features/skills/model'
import {
  candidateWeight,
  predictedSuccess,
  selectExercise,
  targetDifficulty,
  type AdaptiveContext,
} from './selectExercise'

const ex = (id: string, difficulty: 'leicht' | 'mittel' | 'schwer') => ({ id, difficulty })
const pool = [ex('l1', 'leicht'), ex('l2', 'leicht'), ex('m1', 'mittel'), ex('s1', 'schwer')]

describe('targetDifficulty', () => {
  it('gets harder with the score', () => {
    expect([0, 39, 40, 74, 75, 100].map(targetDifficulty)).toEqual([
      'leicht',
      'leicht',
      'mittel',
      'mittel',
      'schwer',
      'schwer',
    ])
  })
})

describe('selectExercise', () => {
  it('returns null without candidates', () => {
    expect(selectExercise([], { score: 0, recentIds: [] })).toBeNull()
  })

  it('prefers the target difficulty', () => {
    expect(selectExercise(pool, { score: 50, recentIds: [] })?.id).toBe('m1')
    expect(selectExercise(pool, { score: 90, recentIds: [] })?.id).toBe('s1')
  })

  it('avoids recently seen exercises', () => {
    expect(selectExercise(pool, { score: 0, recentIds: ['l1'], random: () => 0 })?.id).toBe('l2')
  })

  it('falls back to the nearest difficulty when the target is exhausted', () => {
    expect(selectExercise(pool, { score: 50, recentIds: ['m1'] })?.difficulty).not.toBe('mittel')
  })

  it('still returns something when everything was seen recently', () => {
    const single = [ex('only', 'leicht')]
    expect(selectExercise(single, { score: 0, recentIds: ['only'] })?.id).toBe('only')
  })
})

describe('sub-task exercises', () => {
  const multi = { id: 'mp', difficulty: 'leicht' as const, multipart: true }
  it('are only offered from 40 points on while there are alternatives', () => {
    for (const r of [0, 0.5, 0.99]) {
      expect(
        selectExercise([multi, ex('l1', 'leicht')], { score: 39, recentIds: [], random: () => r })
          ?.id,
      ).toBe('l1')
    }
    expect(selectExercise([multi], { score: 0, recentIds: [] })?.id).toBe('mp')
    expect(
      selectExercise([{ ...multi, difficulty: 'mittel' as const }, ex('l1', 'leicht')], {
        score: 50,
        recentIds: [],
      })?.id,
    ).toBe('mp')
  })
})

describe('adaptive selection', () => {
  const state = (theta: number, n = 10): SkillState => ({
    theta,
    n,
    confidence: Math.min(1, n / 8),
    start: 0,
    level: theta < -0.5 ? 'wackelt' : theta > 1 ? 'sicher' : 'solide',
  })
  const tagged = (id: string, skillId: string | null) => ({
    id,
    difficulty: 'leicht' as const,
    skills: skillId ? [{ skillId, weight: 1 }] : [],
  })
  const candidates = [tagged('frac', 'brueche'), tagged('plain1', null), tagged('plain2', null)]
  const ctx = (model: [string, SkillState][], recentBoosted: boolean[] = []): AdaptiveContext => ({
    model: new Map(model),
    subtopicId: 'sub',
    recentBoosted,
  })
  /** Share of 1000 evenly spread draws that hit the given id. */
  const share = (id: string, adaptive: AdaptiveContext) => {
    let hits = 0
    for (let i = 0; i < 1000; i++)
      if (
        selectExercise(candidates, { score: 0, recentIds: [], random: () => i / 1000, adaptive })
          ?.id === id
      )
        hits++
    return hits / 1000
  }

  it('behaves like before without skill data', () => {
    for (const r of [0, 0.34, 0.5, 0.99]) {
      const opts = { score: 0, recentIds: [], random: () => r }
      expect(selectExercise(candidates, { ...opts, adaptive: ctx([]) })?.id).toBe(
        selectExercise(candidates, opts)?.id,
      )
    }
  })

  it('draws exercises that train a shaky skill more often', () => {
    const shaky = ctx([[skillKey.basis('brueche'), state(-1)]])
    expect(candidateWeight(candidates[0]!, shaky)).toBe(2.5)
    expect(share('frac', shaky)).toBeGreaterThan(share('frac', ctx([])) + 0.2)
  })

  it('ignores skills with too little evidence', () => {
    const unsure = ctx([[skillKey.basis('brueche'), state(-1, 2)]])
    expect(candidateWeight(candidates[0]!, unsure)).toBe(1)
    expect(predictedSuccess(candidates[0]!, unsure)).toBeNull()
  })

  it('halves the weight when the predicted success is below 0.4', () => {
    const hopeless = ctx([[skillKey.subtopic('sub'), state(-3)]])
    expect(predictedSuccess(candidates[1]!, hopeless)).toBeLessThan(0.4)
    expect(candidateWeight(candidates[1]!, hopeless)).toBe(0.5)
  })

  it('allows at most 2 boosted exercises in a row', () => {
    const shaky: [string, SkillState] = [skillKey.basis('brueche'), state(-1)]
    expect(share('frac', ctx([shaky], [true, true]))).toBe(0)
    expect(share('frac', ctx([shaky], [true, false]))).toBeGreaterThan(0)
  })
})
