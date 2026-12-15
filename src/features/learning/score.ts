/**
 * Mastery score per subtopic (0–100), replayed from the last 15 attempts starting at 0:
 * - correct: + a quarter of the distance to 100 (at least +3) → diminishing gains
 * - wrong:   −8, but only while above 70 points
 * - 10 correct in a row → 100
 * An attempt may be partly right (`credit` 0–1, e.g. a sub-task exercise with 3 of 4 points):
 * the gain is scaled by `credit`, the penalty by `1 − credit`, and only `credit = 1` continues
 * the streak. `correct: true/false` = credit 1/0.
 */
export const SCORE_WINDOW = 15
export const STREAK_FOR_FULL_SCORE = 10
const GAIN_FACTOR = 0.25
const MIN_GAIN = 3
const PENALTY = 8
const PENALTY_THRESHOLD = 70

export type ScoredAttempt = { correct: boolean } | { credit: number }

const creditOf = (a: ScoredAttempt) =>
  'credit' in a ? Math.min(1, Math.max(0, a.credit)) : a.correct ? 1 : 0

/** `attempts` in chronological order (oldest first); only the last 15 count. */
export function computeScore(attempts: readonly ScoredAttempt[]): number {
  let score = 0
  let streak = 0
  for (const attempt of attempts.slice(-SCORE_WINDOW)) {
    const credit = creditOf(attempt)
    if (credit > 0) {
      const gain = Math.max(MIN_GAIN, Math.round((100 - score) * GAIN_FACTOR))
      score = Math.min(100, score + Math.round(gain * credit))
    }
    if (credit < 1 && score > PENALTY_THRESHOLD) {
      score = Math.max(0, score - Math.round(PENALTY * (1 - credit)))
    }
    if (credit === 1) {
      streak++
      if (streak >= STREAK_FOR_FULL_SCORE) score = 100
    } else streak = 0
  }
  return score
}

export type AttemptRow = {
  exerciseId: string
  correct: boolean
  /** Sub-task exercises: one run = one go at the exercise, one row per answered part. */
  runId: string | null
  /** Share of the part in the exercise (points_i / Σ points); 1 without parts. */
  weight: number
}

/**
 * One entry per go at an exercise (chronological by first answer): exercises without parts as
 * they are, the parts of a run combined to credit = Σ(weight · correct) / Σ weight of the answered
 * parts (an abandoned run counts with what was answered).
 */
export function groupRuns(rows: readonly AttemptRow[]): { exerciseId: string; credit: number }[] {
  const out: { exerciseId: string; credit: number; got: number; total: number }[] = []
  const byRun = new Map<string, (typeof out)[number]>()
  for (const r of rows) {
    if (!r.runId) {
      out.push({ exerciseId: r.exerciseId, credit: r.correct ? 1 : 0, got: 0, total: 0 })
      continue
    }
    let run = byRun.get(r.runId)
    if (!run) {
      run = { exerciseId: r.exerciseId, credit: 0, got: 0, total: 0 }
      byRun.set(r.runId, run)
      out.push(run)
    }
    run.total += r.weight
    if (r.correct) run.got += r.weight
    run.credit = run.total > 0 ? Math.round((run.got / run.total) * 1000) / 1000 : 0
  }
  return out.map(({ exerciseId, credit }) => ({ exerciseId, credit }))
}

export type MasteryLevel = 'neu' | 'anfang' | 'ueben' | 'sicher' | 'gemeistert'

export function masteryLevel(score: number, attemptCount: number): MasteryLevel {
  if (attemptCount === 0) return 'neu'
  if (score >= 100) return 'gemeistert'
  if (score >= 70) return 'sicher'
  if (score >= 40) return 'ueben'
  return 'anfang'
}

export const masteryLabels: Record<MasteryLevel, string> = {
  neu: 'Neu',
  anfang: 'Am Anfang',
  ueben: 'Am Üben',
  sicher: 'Sicher',
  gemeistert: 'Gemeistert',
}

/** Topic progress: average score over all its subtopics (untouched ones count as 0). */
export function topicProgress(
  subtopicIds: readonly string[],
  progress: ReadonlyMap<string, { score: number; attemptCount: number }> | undefined,
) {
  if (subtopicIds.length === 0) return { score: 0, attemptCount: 0, started: 0 }
  let sum = 0
  let attemptCount = 0
  let started = 0
  for (const id of subtopicIds) {
    const p = progress?.get(id)
    sum += p?.score ?? 0
    attemptCount += p?.attemptCount ?? 0
    if (p && p.attemptCount > 0) started++
  }
  return { score: Math.round(sum / subtopicIds.length), attemptCount, started }
}
