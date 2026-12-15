import { describe, expect, it } from 'vitest'
import {
  computeSkillModel,
  confidence,
  learningRate,
  predictSuccess,
  replay,
  skillLevel,
  type SkillEvent,
} from './model'

const ev = (
  outcome: number,
  i: number,
  opts: Partial<Pick<SkillEvent, 'weight' | 'difficulty'>> = {},
): SkillEvent => ({
  outcome,
  weight: opts.weight ?? 1,
  difficulty: opts.difficulty ?? 'mittel',
  createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
})
const series = (outcomes: number[]) => outcomes.map((o, i) => ev(o, i))

describe('predictSuccess', () => {
  it('is 0.5 when ability matches difficulty and falls with harder exercises', () => {
    expect(predictSuccess(0, 'mittel')).toBeCloseTo(0.5)
    expect(predictSuccess(0, 'leicht')).toBeGreaterThan(predictSuccess(0, 'schwer'))
    expect(predictSuccess(0, null)).toBeCloseTo(0.5)
  })
})

describe('replay', () => {
  it('rises with every correct and falls with every wrong answer (monotone updates)', () => {
    let prev = 0
    for (let i = 1; i <= 10; i++) {
      const t = replay(series(Array(i).fill(1)))
      expect(t).toBeGreaterThan(prev)
      prev = t
    }
    prev = 0
    for (let i = 1; i <= 10; i++) {
      const t = replay(series(Array(i).fill(0)))
      expect(t).toBeLessThan(prev)
      prev = t
    }
  })

  it('weights the update by the event weight', () => {
    const full = replay([ev(1, 0)])
    const half = replay([ev(1, 0, { weight: 0.5 })])
    expect(half).toBeCloseTo(full / 2)
  })

  it('gains more for solving a hard exercise than an easy one', () => {
    expect(replay([ev(1, 0, { difficulty: 'schwer' })])).toBeGreaterThan(
      replay([ev(1, 0, { difficulty: 'leicht' })]),
    )
  })

  it('sorts by time regardless of input order', () => {
    const events = series([1, 0, 1, 1, 0])
    expect(replay([...events].reverse())).toBe(replay(events))
  })
})

describe('learningRate', () => {
  it('decreases with experience and never drops below the minimum', () => {
    expect(learningRate(0)).toBeCloseTo(0.6)
    expect(learningRate(10)).toBeLessThan(learningRate(1))
    expect(learningRate(1000)).toBe(0.15)
  })
})

describe('confidence and level', () => {
  it('needs 4 events for confidence 0.5 and 8 for full confidence', () => {
    expect(confidence(3)).toBeLessThan(0.5)
    expect(confidence(4)).toBe(0.5)
    expect(confidence(20)).toBe(1)
  })

  it('maps θ to levels only with enough confidence', () => {
    expect(skillLevel(-2, 2)).toBe('unbekannt')
    expect(skillLevel(-0.6, 8)).toBe('wackelt')
    expect(skillLevel(0, 8)).toBe('solide')
    expect(skillLevel(1.1, 8)).toBe('sicher')
  })
})

describe('computeSkillModel', () => {
  it('returns the same output for the same input', () => {
    const events = new Map([
      ['a', series([1, 0, 1])],
      ['b', series([0])],
    ])
    const parents = new Map([['b', ['a']]])
    expect(computeSkillModel(events, parents)).toEqual(computeSkillModel(events, parents))
  })

  it('lets a new skill inherit the mean θ of its parents that have data', () => {
    const strong = series([1, 1, 1, 1, 1, 1])
    const weak = series([0, 0, 0, 0, 0, 0])
    const model = computeSkillModel(
      new Map([
        ['p1', strong],
        ['p2', weak],
      ]),
      new Map([
        ['child', ['p1', 'p2', 'no-data']],
        ['onlyStrong', ['p1']],
      ]),
    )
    const p1 = model.get('p1')!.theta
    const p2 = model.get('p2')!.theta
    expect(model.get('child')!.theta).toBeCloseTo((p1 + p2) / 2)
    expect(model.get('child')!.n).toBe(0)
    expect(model.get('onlyStrong')!.theta).toBeCloseTo(p1)
  })

  it('starts at 0 without parent data and does not inherit from 3 events on', () => {
    const parentEvents = series([1, 1, 1, 1, 1])
    const model = computeSkillModel(
      new Map([
        ['p', parentEvents],
        ['experienced', series([1, 0, 1])],
      ]),
      new Map([
        ['orphan', ['missing']],
        ['experienced', ['p']],
      ]),
    )
    expect(model.get('orphan')!.theta).toBe(0)
    expect(model.get('experienced')!.theta).toBeCloseTo(replay(series([1, 0, 1])))
  })

  it('survives cycles in the parent graph', () => {
    const model = computeSkillModel(
      new Map([
        ['a', series([1])],
        ['b', series([0])],
      ]),
      new Map([
        ['a', ['b']],
        ['b', ['a']],
      ]),
    )
    expect(Number.isFinite(model.get('a')!.theta)).toBe(true)
    expect(Number.isFinite(model.get('b')!.theta)).toBe(true)
  })

  it('computes 60 skills × 40 events in under 5 ms', () => {
    const events = new Map(
      Array.from({ length: 60 }, (_, s) => [
        `s${s}`,
        Array.from({ length: 40 }, (_, i) => ev((s + i) % 3 === 0 ? 0 : 1, i)),
      ]),
    )
    const parents = new Map(Array.from({ length: 59 }, (_, s) => [`s${s + 1}`, [`s${s}`]]))
    computeSkillModel(events, parents) // warm-up (JIT)
    // Best of 5: the full suite runs files in parallel, a single run can be preempted.
    const times = Array.from({ length: 5 }, () => {
      const start = performance.now()
      computeSkillModel(events, parents)
      return performance.now() - start
    })
    expect(Math.min(...times)).toBeLessThan(5)
  })
})
