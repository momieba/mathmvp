import { computeScore, groupRuns, masteryLevel, topicProgress } from './score'

const run = (pattern: string) => [...pattern].map((c) => ({ correct: c === 'r' }))

describe('computeScore', () => {
  it('starts at 0', () => {
    expect(computeScore([])).toBe(0)
  })

  it('adds less the higher the score is', () => {
    expect([1, 2, 3, 4, 5].map((n) => computeScore(run('r'.repeat(n))))).toEqual([
      25, 44, 58, 69, 77,
    ])
  })

  it('does not deduct points at or below 70', () => {
    expect(computeScore(run('rrrr' + 'f'))).toBe(69)
    expect(computeScore(run('ff'))).toBe(0)
  })

  it('deducts a few points above 70', () => {
    expect(computeScore(run('rrrrr' + 'f'))).toBe(77 - 8)
  })

  it('gives 100 for 10 correct in a row', () => {
    expect(computeScore(run('r'.repeat(9)))).toBeLessThan(100)
    expect(computeScore(run('r'.repeat(10)))).toBe(100)
    expect(computeScore(run('ff' + 'r'.repeat(10)))).toBe(100)
  })

  it('only counts the last 15 attempts', () => {
    // 10 wrong answers long ago do not matter once 15 newer attempts exist
    expect(computeScore(run('f'.repeat(10) + 'r'.repeat(15)))).toBe(100)
    // a streak interrupted inside the window is not 10 in a row
    expect(computeScore(run('rrrrrrfrrrr'))).toBeLessThan(100)
  })

  it('never leaves 0..100', () => {
    for (const p of ['r'.repeat(40), 'rf'.repeat(20), 'f'.repeat(20)]) {
      const s = computeScore(run(p))
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThanOrEqual(100)
    }
  })
})

describe('masteryLevel', () => {
  it('maps scores to levels', () => {
    expect(masteryLevel(0, 0)).toBe('neu')
    expect(masteryLevel(0, 3)).toBe('anfang')
    expect(masteryLevel(55, 5)).toBe('ueben')
    expect(masteryLevel(80, 8)).toBe('sicher')
    expect(masteryLevel(100, 10)).toBe('gemeistert')
  })
})

describe('topicProgress', () => {
  it('averages over all subtopics, untouched ones count as 0', () => {
    const progress = new Map([
      ['a', { score: 100, attemptCount: 10 }],
      ['b', { score: 50, attemptCount: 4 }],
    ])
    expect(topicProgress(['a', 'b', 'c'], progress)).toEqual({
      score: 50,
      attemptCount: 14,
      started: 2,
    })
  })
  it('is 0 without subtopics or progress', () => {
    expect(topicProgress([], undefined)).toEqual({ score: 0, attemptCount: 0, started: 0 })
    expect(topicProgress(['a'], undefined)).toEqual({ score: 0, attemptCount: 0, started: 0 })
  })
})

describe('partial credit (sub-task exercises)', () => {
  it('treats credit 1/0 like correct/wrong', () => {
    const bools = run('rrwrrrw')
    expect(computeScore(bools.map((a) => ({ credit: a.correct ? 1 : 0 })))).toBe(
      computeScore(bools),
    )
  })

  it('scales the gain by the credit and breaks the streak below 1', () => {
    expect(computeScore([{ credit: 0.5 }])).toBe(computeScore([{ correct: true }]) / 2 + 0.5)
    const nineRight = run('rrrrrrrrr')
    expect(computeScore([...nineRight, { credit: 0.75 }])).toBeLessThan(100)
    expect(computeScore([...nineRight, { correct: true }])).toBe(100)
  })

  it('scales the penalty above 70 by 1 − credit', () => {
    const high = run('rrrrrr') // > 70
    const base = computeScore(high)
    expect(base).toBeGreaterThan(70)
    expect(computeScore([...high, { correct: false }])).toBe(base - 8)
    const partly = computeScore([...high, { credit: 0.75 }])
    expect(partly).toBeGreaterThan(base - 8)
  })
})

describe('groupRuns', () => {
  it('combines the parts of a run to one entry with credit = Σ weight·correct / Σ weight', () => {
    const rows = [
      { exerciseId: 'x', correct: true, runId: null, weight: 1 },
      { exerciseId: 'm', correct: true, runId: 'r1', weight: 0.5 },
      { exerciseId: 'y', correct: false, runId: null, weight: 1 },
      { exerciseId: 'm', correct: false, runId: 'r1', weight: 0.25 },
      { exerciseId: 'm', correct: true, runId: 'r1', weight: 0.25 },
    ]
    expect(groupRuns(rows)).toEqual([
      { exerciseId: 'x', credit: 1 },
      { exerciseId: 'm', credit: 0.75 },
      { exerciseId: 'y', credit: 0 },
    ])
  })

  it('counts an abandoned run with the answered parts only', () => {
    expect(groupRuns([{ exerciseId: 'm', correct: true, runId: 'r', weight: 0.2 }])).toEqual([
      { exerciseId: 'm', credit: 1 },
    ])
  })
})
