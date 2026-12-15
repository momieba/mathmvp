import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { computeSkillModel, skillKey, type SkillEvent, type SkillState } from './model'

export const SKILL_MODEL_KEY = ['skill-model'] as const

/**
 * Student model of the signed-in user (stage 5), computed in the app from the view
 * `my_skill_events` (last 40 events per skill). Inheritance uses the `parent` of basis skills;
 * subtopic prerequisites are left out – inheritance only matters below 3 events, where the
 * model is not used yet (confidence < 0.5).
 */
export function useSkillModel(enabled = true) {
  return useQuery({
    queryKey: SKILL_MODEL_KEY,
    enabled,
    queryFn: async (): Promise<Map<string, SkillState>> => {
      const [events, skills] = await Promise.all([
        supabase
          .from('my_skill_events')
          .select('skill_id, subtopic_id, outcome, weight, difficulty, created_at'),
        supabase.from('skills').select('id, parent_id').not('parent_id', 'is', null),
      ])
      if (events.error) throw events.error
      if (skills.error) throw skills.error

      const byKey = new Map<string, SkillEvent[]>()
      for (const e of events.data) {
        const key = e.skill_id
          ? skillKey.basis(e.skill_id)
          : e.subtopic_id
            ? skillKey.subtopic(e.subtopic_id)
            : null
        if (!key || e.outcome === null || e.weight === null || !e.created_at) continue
        const list = byKey.get(key) ?? []
        list.push({
          outcome: Number(e.outcome),
          weight: Number(e.weight),
          difficulty: e.difficulty,
          createdAt: e.created_at,
        })
        byKey.set(key, list)
      }
      const parents = new Map(
        skills.data.map((s) => [skillKey.basis(s.id), [skillKey.basis(s.parent_id!)]]),
      )
      return computeSkillModel(byKey, parents)
    },
  })
}
