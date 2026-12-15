import type { Difficulty } from '@/features/content/enums'
import { MIN_CONFIDENCE, predictSuccess, skillKey, type SkillState } from '@/features/skills/model'

const ORDER: Difficulty[] = ['leicht', 'mittel', 'schwer', 'sehr_schwer']

/** Difficulty that fits the current score: start easy, get harder as mastery grows. */
export function targetDifficulty(score: number): Difficulty {
  if (score < 40) return 'leicht'
  if (score < 75) return 'mittel'
  return 'schwer'
}

export type Candidate = {
  id: string
  difficulty: Difficulty
  /** Basis-skill tags (only used by the adaptive selection). */
  skills?: readonly { skillId: string; weight: number }[]
  /** Exercise with sub-tasks: only from MULTIPART_MIN_SCORE on (if there are alternatives). */
  multipart?: boolean
}

/** Sub-task exercises are long and mostly hard: offered from this score on. */
export const MULTIPART_MIN_SCORE = 40

/**
 * Adaptive selection (stage 6 of docs/specs/2026-11-25-skill-modell-und-wiederholung.md).
 * Assumptions – tune here:
 * - promotion bonus: + 1.5 · tag weight per tagged basis skill that is "wackelt" (confidence ≥ 0.5);
 * - frustration brake: predicted success < 0.4 halves the weight (prediction = minimum over the
 *   subtopic and the tagged basis skills with confidence ≥ 0.5);
 * - mix: at most 2 of 3 exercises in a row with promotion bonus.
 * Without skill data every candidate weighs 1 → same behaviour as without adaptive selection.
 */
export const PROMOTION_BONUS = 1.5
export const FRUSTRATION_THRESHOLD = 0.4
export const FRUSTRATION_FACTOR = 0.5
export const MAX_BOOSTED_IN_A_ROW = 2

export type AdaptiveContext = {
  model: ReadonlyMap<string, SkillState>
  subtopicId: string
  /** Whether the previous picks had a promotion bonus, newest first. */
  recentBoosted: readonly boolean[]
}

const usable = (s: SkillState | undefined): s is SkillState => !!s && s.confidence >= MIN_CONFIDENCE

/** Promotion bonus of a candidate: shaky basis skills it trains. */
export function promotionBonus(
  c: Pick<Candidate, 'skills'>,
  model: ReadonlyMap<string, SkillState>,
): number {
  return (c.skills ?? []).reduce((sum, tag) => {
    const s = model.get(skillKey.basis(tag.skillId))
    return usable(s) && s.level === 'wackelt' ? sum + PROMOTION_BONUS * tag.weight : sum
  }, 0)
}

/** Predicted success: weakest of subtopic and tagged basis skills (null without usable data). */
export function predictedSuccess(c: Candidate, ctx: AdaptiveContext): number | null {
  const states = [
    ctx.model.get(skillKey.subtopic(ctx.subtopicId)),
    ...(c.skills ?? []).map((t) => ctx.model.get(skillKey.basis(t.skillId))),
  ].filter(usable)
  if (states.length === 0) return null
  return Math.min(...states.map((s) => predictSuccess(s.theta, c.difficulty)))
}

export function candidateWeight(c: Candidate, ctx: AdaptiveContext): number {
  const p = predictedSuccess(c, ctx)
  const weight = 1 + promotionBonus(c, ctx.model)
  return p !== null && p < FRUSTRATION_THRESHOLD ? weight * FRUSTRATION_FACTOR : weight
}

/**
 * Picks the next exercise: avoids the most recently seen ones (if possible) and prefers the
 * target difficulty, falling back to the nearest available difficulty. With `adaptive`, the
 * candidates of that difficulty are drawn by weight instead of uniformly.
 */
export function selectExercise<T extends Candidate>(
  candidates: readonly T[],
  opts: {
    score: number
    recentIds: readonly string[]
    random?: () => number
    adaptive?: AdaptiveContext
  },
): T | null {
  if (opts.score < MULTIPART_MIN_SCORE) {
    const single = candidates.filter((c) => !c.multipart)
    if (single.length > 0) candidates = single
  }
  if (candidates.length === 0) return null
  const random = opts.random ?? Math.random
  const recent = new Set(opts.recentIds.slice(0, Math.min(5, candidates.length - 1)))
  const fresh = candidates.filter((c) => !recent.has(c.id))
  const pool = fresh.length > 0 ? fresh : [...candidates]

  const target = ORDER.indexOf(targetDifficulty(opts.score))
  const distance = (c: T) => Math.abs(ORDER.indexOf(c.difficulty) - target)
  const best = Math.min(...pool.map(distance))
  let matching = pool.filter((c) => distance(c) === best)

  const ctx = opts.adaptive
  if (!ctx) return matching[Math.floor(random() * matching.length)] ?? null

  const boostedStreak = ctx.recentBoosted.slice(0, MAX_BOOSTED_IN_A_ROW).filter(Boolean).length
  if (boostedStreak >= MAX_BOOSTED_IN_A_ROW) {
    const unboosted = matching.filter((c) => promotionBonus(c, ctx.model) === 0)
    if (unboosted.length > 0) matching = unboosted
  }
  const weights = matching.map((c) => candidateWeight(c, ctx))
  let r = random() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < matching.length; i++) {
    r -= weights[i]!
    if (r < 0) return matching[i]!
  }
  return matching[matching.length - 1] ?? null
}
