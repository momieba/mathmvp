import type { Difficulty } from '../content/enums'

/**
 * Student model: one ability θ per skill (Elo/Rasch style), replayed in the app from the raw
 * evidence in `skill_events` (view `my_skill_events`, last 40 events per skill).
 * Plan: docs/specs/2026-11-25-skill-modell-und-wiederholung.md, stage 5. Start assumptions –
 * tune here (no migration needed, the raw events stay the truth):
 * - θ starts at 0; exercise difficulty b by level (DIFFICULTY_B);
 * - success probability P = σ(θ − b);
 * - update per event, oldest first: θ ← θ + K · w · (outcome − P),
 *   K = 0.6 / (1 + 0.1 · n), at least 0.15 (n = events of the skill so far): fast at first, stable later;
 * - inheritance: a skill with fewer than 3 events starts at the mean θ of its parents
 *   (`parent` for basis skills, prerequisites for subtopics) that have data, otherwise at 0;
 * - confidence = min(1, n / 8); recommendations and selection use only confidence ≥ 0.5;
 * - level: θ < −0.5 shaky, θ > 1 secure, else solid; "unknown" while confidence < 0.5.
 * Skills stay invisible for students (SKILL_INSIGHTS_ENABLED, stage 6).
 */
export const DIFFICULTY_B: Record<Difficulty, number> = {
  leicht: -1,
  mittel: 0,
  schwer: 1,
  sehr_schwer: 2,
}
export const K_BASE = 0.6
export const K_DECAY = 0.1
export const K_MIN = 0.15
export const INHERIT_BELOW_EVENTS = 3
export const CONFIDENCE_FULL_EVENTS = 8
export const MIN_CONFIDENCE = 0.5
export const SHAKY_THETA = -0.5
export const SECURE_THETA = 1

export type SkillLevel = 'unbekannt' | 'wackelt' | 'solide' | 'sicher'

/** One evidence row; `difficulty` null (should not happen) counts as "mittel". */
export type SkillEvent = {
  outcome: number
  weight: number
  difficulty: Difficulty | null
  createdAt: string
}

export type SkillState = {
  theta: number
  /** Start value before the own events (0 or inherited from parents). */
  start: number
  n: number
  confidence: number
  level: SkillLevel
}

/** Key of a skill in the model: basis skills and topic skills (subtopics) share one model. */
export const skillKey = {
  basis: (skillId: string) => `skill:${skillId}`,
  subtopic: (subtopicId: string) => `subtopic:${subtopicId}`,
}

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

/** Predicted probability of solving an exercise of the given difficulty. */
export function predictSuccess(theta: number, difficulty: Difficulty | null): number {
  return sigmoid(theta - DIFFICULTY_B[difficulty ?? 'mittel'])
}

export function learningRate(n: number): number {
  return Math.max(K_MIN, K_BASE / (1 + K_DECAY * n))
}

export function confidence(n: number): number {
  return Math.min(1, n / CONFIDENCE_FULL_EVENTS)
}

export function skillLevel(theta: number, n: number): SkillLevel {
  if (confidence(n) < MIN_CONFIDENCE) return 'unbekannt'
  if (theta < SHAKY_THETA) return 'wackelt'
  if (theta > SECURE_THETA) return 'sicher'
  return 'solide'
}

/**
 * Replays the events (any order, sorted here by time) starting at θ0. `onPredict` receives the
 * prediction made before each event (for the calibration in `skills:report`).
 */
export function replay(
  events: readonly SkillEvent[],
  theta0 = 0,
  onPredict?: (p: number, event: SkillEvent) => void,
): number {
  const sorted = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  let theta = theta0
  sorted.forEach((e, n) => {
    const p = predictSuccess(theta, e.difficulty)
    onPredict?.(p, e)
    theta += learningRate(n) * e.weight * (e.outcome - p)
  })
  return theta
}

/**
 * Computes the state of every skill that has events or appears in `parents`.
 * `parents`: skill key → keys it inherits from (parent skill resp. prerequisite subtopics).
 * Deterministic: same input → same output. Cycles in `parents` are ignored.
 */
export function computeSkillModel(
  events: ReadonlyMap<string, readonly SkillEvent[]>,
  parents: ReadonlyMap<string, readonly string[]> = new Map(),
): Map<string, SkillState> {
  const thetas = new Map<string, { theta: number; start: number }>()
  const visiting = new Set<string>()

  const compute = (key: string): { theta: number; start: number } => {
    const known = thetas.get(key)
    if (known !== undefined) return known
    const own = events.get(key) ?? []
    let theta0 = 0
    if (own.length < INHERIT_BELOW_EVENTS) {
      visiting.add(key)
      const inherited = (parents.get(key) ?? [])
        .filter((p) => !visiting.has(p) && (events.get(p)?.length ?? 0) > 0)
        .map((p) => compute(p).theta)
      visiting.delete(key)
      if (inherited.length > 0) theta0 = inherited.reduce((a, b) => a + b, 0) / inherited.length
    }
    const result = { theta: replay(own, theta0), start: theta0 }
    // Do not cache values computed while a cycle partner was skipped – they depend on the path.
    if (visiting.size === 0) thetas.set(key, result)
    return result
  }

  const keys = new Set([...events.keys(), ...parents.keys()])
  return new Map(
    [...keys].map((key) => {
      const n = events.get(key)?.length ?? 0
      const { theta, start } = compute(key)
      return [key, { theta, start, n, confidence: confidence(n), level: skillLevel(theta, n) }]
    }),
  )
}
