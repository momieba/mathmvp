import { buildLearningPath, EXAM_READY_SCORE, isSectionDone } from './path'

const sub = (id: string) => ({ id, slug: id, title: `Titel ${id}` })
const [a, b, c] = [sub('a'), sub('b'), sub('c')]
const p = (score: number, attemptCount = 6) => ({ score, attemptCount })

const path = (
  progress: [string, { score: number; attemptCount: number }][] = [],
  prerequisites: [string, ReturnType<typeof sub>[]][] = [],
) =>
  buildLearningPath({
    subtopics: [a, b, c],
    progress: new Map(progress),
    prerequisites: new Map(prerequisites),
  })

describe('isSectionDone', () => {
  it('needs level "sicher" (70 points) or better', () => {
    expect(isSectionDone(undefined)).toBe(false)
    expect(isSectionDone(p(69))).toBe(false)
    expect(isSectionDone(p(70))).toBe(true)
    expect(isSectionDone(p(100, 10))).toBe(true)
  })
})

describe('buildLearningPath', () => {
  it('starts with the first section when nothing has been practised', () => {
    const r = path()
    expect(r.steps.map((s) => s.status)).toEqual(['current', 'open', 'open'])
    expect(r.current?.subtopic).toBe(a)
    expect(r.examReady).toBe(false)
  })

  it('continues with the first section that does not sit yet, even after a gap', () => {
    const r = path([
      ['a', p(80)],
      ['b', p(30)],
      ['c', p(90)],
    ])
    expect(r.steps.map((s) => s.status)).toEqual(['done', 'current', 'done'])
    expect(r.current?.subtopic).toBe(b)
  })

  it('has no current section when everything sits', () => {
    const r = path([
      ['a', p(80)],
      ['b', p(75)],
      ['c', p(100, 10)],
    ])
    expect(r.steps.every((s) => s.status === 'done')).toBe(true)
    expect(r.current).toBeNull()
    expect(r.examReady).toBe(true)
  })

  it('suggests repeating a weak prerequisite first, but keeps the section as current', () => {
    const r = path([['x', p(20, 4)]], [['a', [sub('x')]]])
    expect(r.current?.subtopic).toBe(a)
    expect(r.current?.repeatFirst?.id).toBe('x')
  })

  it('picks the weakest of several weak prerequisites', () => {
    const r = path(
      [
        ['x', p(45, 4)],
        ['y', p(10, 5)],
      ],
      [['a', [sub('x'), sub('y')]]],
    )
    expect(r.current?.repeatFirst?.id).toBe('y')
  })

  it('ignores prerequisites that are unpractised, barely practised or fine', () => {
    const r = path(
      [
        ['y', p(10, 2)],
        ['z', p(60, 5)],
      ],
      [['a', [sub('x'), sub('y'), sub('z')]]],
    )
    expect(r.current?.repeatFirst).toBeNull()
  })

  it('only looks at the prerequisites of the current section', () => {
    const r = path([['x', p(10, 5)]], [['b', [sub('x')]]])
    expect(r.current?.subtopic).toBe(a)
    expect(r.current?.repeatFirst).toBeNull()
  })

  describe('exam readiness', () => {
    const ready = (scores: (number | null)[]) =>
      path(
        scores.flatMap((s, i) =>
          s === null ? [] : [['abc'[i]!, p(s, 3)] as [string, ReturnType<typeof p>]],
        ),
      ).examReady

    it('is true when every section reached the ready score', () => {
      expect(ready([EXAM_READY_SCORE, 55, 90])).toBe(true)
    })
    it('is false if one section is below it or untouched', () => {
      expect(ready([EXAM_READY_SCORE - 1, 55, 90])).toBe(false)
      expect(ready([60, 55, null])).toBe(false)
    })
    it('is false without sections', () => {
      expect(
        buildLearningPath({ subtopics: [], progress: new Map(), prerequisites: new Map() })
          .examReady,
      ).toBe(false)
    })
  })

  it('works while progress or prerequisites are still loading', () => {
    const r = buildLearningPath({ subtopics: [a], progress: undefined, prerequisites: undefined })
    expect(r.current?.subtopic).toBe(a)
  })
})
