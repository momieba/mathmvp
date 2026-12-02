import {
  SHAKY_SCORE,
  WEAK_PREREQUISITE_MIN_ATTEMPTS,
  WEAK_PREREQUISITE_SCORE,
  type SubtopicRef,
} from './recommendations'
import { masteryLevel } from './score'

/**
 * Learning path of a topic (topic page). Rules – tune here:
 * - A section is **done** ("sitzt") at level "sicher" or better (`masteryLevel`: ≥ 70 points after
 *   at least one attempt; from 0 that takes about five correct answers in a row).
 * - **Weiter mit** = the first section in path order that is not done. If that section has a
 *   prerequisite that is practised but weak (≥ 3 attempts, < 50 points – same limits as the
 *   review recommendations), it is reported as `repeatFirst` (suggested before the section, never
 *   forced). Prerequisites never practised do not count here: students may know them from school.
 * - All other not-done sections are **open**; every section stays freely clickable.
 * - The exam is **ready** when every section has been practised and reached at least
 *   `EXAM_READY_SCORE` points (below that a section counts as shaky). Starting is always possible.
 */
export const EXAM_READY_SCORE = SHAKY_SCORE

type Progress = { score: number; attemptCount: number }
export type StepStatus = 'done' | 'current' | 'open'

export type LearningPath<T extends SubtopicRef> = {
  steps: { subtopic: T; status: StepStatus }[]
  /** The section to continue with; null when all sections are done (or there are none). */
  current: { subtopic: T; repeatFirst: SubtopicRef | null } | null
  examReady: boolean
}

export function isSectionDone(progress: Progress | undefined): boolean {
  if (!progress) return false
  const level = masteryLevel(progress.score, progress.attemptCount)
  return level === 'sicher' || level === 'gemeistert'
}

function weakestPrerequisite(
  prerequisites: readonly SubtopicRef[],
  progress: ReadonlyMap<string, Progress> | undefined,
): SubtopicRef | null {
  const weak = prerequisites
    .map((p) => ({ p, progress: progress?.get(p.id) }))
    .filter(
      (x) =>
        x.progress &&
        x.progress.attemptCount >= WEAK_PREREQUISITE_MIN_ATTEMPTS &&
        x.progress.score < WEAK_PREREQUISITE_SCORE,
    )
    .sort((a, b) => a.progress!.score - b.progress!.score)
  return weak[0]?.p ?? null
}

export function buildLearningPath<T extends SubtopicRef>(args: {
  /** In path order (`sort_order`). */
  subtopics: readonly T[]
  progress: ReadonlyMap<string, Progress> | undefined
  /** Prerequisites per subtopic id. */
  prerequisites: ReadonlyMap<string, readonly SubtopicRef[]> | undefined
}): LearningPath<T> {
  const { subtopics, progress, prerequisites } = args
  const firstOpen = subtopics.find((s) => !isSectionDone(progress?.get(s.id)))
  const statusOf = (s: T): StepStatus =>
    isSectionDone(progress?.get(s.id)) ? 'done' : s === firstOpen ? 'current' : 'open'
  const steps = subtopics.map((s) => ({ subtopic: s, status: statusOf(s) }))
  const examReady =
    subtopics.length > 0 &&
    subtopics.every((s) => {
      const p = progress?.get(s.id)
      return !!p && p.attemptCount > 0 && p.score >= EXAM_READY_SCORE
    })
  return {
    steps,
    current: firstOpen
      ? {
          subtopic: firstOpen,
          repeatFirst: weakestPrerequisite(
            (prerequisites?.get(firstOpen.id) ?? []).filter((p) => p.id !== firstOpen.id),
            progress,
          ),
        }
      : null,
    examReady,
  }
}
