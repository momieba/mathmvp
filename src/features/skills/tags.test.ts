import { unknownSkillTags } from './tags'

describe('unknownSkillTags', () => {
  const catalog = new Set(['bruchrechnung', 'wurzeln'])

  it('lists tags missing from the catalog per exercise', () => {
    const exercises = [
      { key: 'a-001', skills: [{ skill: 'bruchrechnung', weight: 1 as const }] },
      {
        key: 'a-002',
        skills: [
          { skill: 'wurzeln', weight: 0.5 as const },
          { skill: 'tippfehler', weight: 0.25 as const },
        ],
      },
      { key: 'a-003' },
    ]
    expect(unknownSkillTags(exercises, catalog)).toEqual(['a-002: tippfehler'])
  })

  it('returns nothing for untagged exercises', () => {
    expect(unknownSkillTags([{ key: 'a-001' }, { key: 'a-002', skills: [] }], catalog)).toEqual([])
  })
})
