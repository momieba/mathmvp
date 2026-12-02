import { lessonFixture } from './fixture'
import { lessonFileProblem, lessonSchema, splitLesson } from './schema'

const messages = (data: unknown) => {
  const r = lessonSchema.safeParse(data)
  return r.success ? [] : r.error.issues.map((i) => i.message)
}

describe('lessonSchema', () => {
  it('accepts a complete lesson, also with diagram and a second example', () => {
    const base = lessonFixture()
    expect(messages(base)).toEqual([])
    expect(
      messages({
        ...base,
        diagram: { kind: 'table', header: ['a'], rows: [['1']] },
        examples: [base.examples[0], { ...base.examples[0]!, prompt: 'Noch eine.' }],
      }),
    ).toEqual([])
  })

  it('accepts free-text steps as in exercises', () => {
    const base = lessonFixture()
    const ex = { ...base.examples[0]!, solution: { steps: [{ text: 'Rechne.' }], result: '1' } }
    expect(messages({ ...base, examples: [ex] })).toEqual([])
  })

  it('needs 1–2 examples and 2–4 mistakes', () => {
    const base = lessonFixture()
    expect(messages({ ...base, examples: [] }).length).toBeGreaterThan(0)
    expect(
      messages({ ...base, examples: [base.examples[0], base.examples[0], base.examples[0]] }),
    ).not.toEqual([])
    expect(messages({ ...base, mistakes: ['nur einer'] }).length).toBeGreaterThan(0)
    expect(messages({ ...base, mistakes: ['a', 'b', 'c', 'd', 'e'] }).length).toBeGreaterThan(0)
  })

  it('rejects unknown fields (typos), empty and overlong texts', () => {
    const base = lessonFixture()
    expect(messages({ ...base, videos: [] }).length).toBeGreaterThan(0)
    expect(messages({ ...base, rule: '   ' }).length).toBeGreaterThan(0)
    expect(messages({ ...base, explanation: 'x'.repeat(1801) }).length).toBeGreaterThan(0)
  })

  it('rejects a malformed step and a bad subtopic slug', () => {
    const base = lessonFixture()
    const bad = { ...base.examples[0]!, solution: { steps: [{ mathe: 'x' }], result: '1' } }
    expect(messages({ ...base, examples: [bad] }).length).toBeGreaterThan(0)
    expect(messages({ ...base, subtopic: 'Baum Diagramme' }).length).toBeGreaterThan(0)
  })
})

describe('splitLesson / lessonFileProblem', () => {
  it('separates the subtopic from the stored content', () => {
    const { subtopic, content } = splitLesson(lessonFixture())
    expect(subtopic).toBe('baumdiagramme-zweistufig')
    expect(content).not.toHaveProperty('subtopic')
    expect(content.rule).toBeDefined()
  })

  it('flags a file name that differs from the subtopic', () => {
    const l = lessonFixture()
    expect(lessonFileProblem('drafts/lessons/baumdiagramme-zweistufig.json', l)).toBeNull()
    expect(lessonFileProblem('drafts\\lessons\\anderes.json', l)).toMatch(/does not match/)
  })
})
