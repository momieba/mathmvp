import { createRestrictedMath } from './mathScope'
import { isMultipart, partLabel, type Exercise, type ExercisePart } from './schema'

const math = createRestrictedMath()

/** Scope of a `followUp` expression: label (`a`, `b`, …) → value of each `dependsOn` part. */
export function followUpScope(
  part: ExercisePart,
  valueOf: (index: number) => number,
): Record<string, number> {
  return Object.fromEntries((part.dependsOn ?? []).map((d) => [partLabel(d), valueOf(d)]))
}

/** Evaluates `followUp` of a part with the given values of its `dependsOn` parts. */
export function evaluateFollowUp(part: ExercisePart, valueOf: (index: number) => number): number {
  const result: unknown = math.evaluate(part.followUp!, followUpScope(part, valueOf))
  if (typeof result !== 'number' || !Number.isFinite(result))
    throw new Error(`followUp "${part.followUp}" must evaluate to a number`)
  return result
}

/**
 * Self-check of every `followUp`: with the correct values of the earlier parts it must give the
 * part's own `answer.value` (± tolerance). Problems as "<key> b): …". Called by drafts:validate,
 * content:import and the generator (the Zod schema stays free of mathjs, it ships in the app).
 */
export function followUpProblems(exercises: readonly Exercise[]): string[] {
  return exercises.filter(isMultipart).flatMap((e) =>
    e.parts.flatMap((part, i) => {
      if (part.type !== 'numeric' || part.followUp === undefined) return []
      const where = `${e.key} ${partLabel(i)})`
      const correctValue = (d: number) => {
        const dep = e.parts[d]
        if (dep?.type !== 'numeric') throw new Error(`part ${partLabel(d)}) is not numeric`)
        return dep.answer.value
      }
      try {
        const value = evaluateFollowUp(part, correctValue)
        const tolerance = Math.max(part.answer.tolerance, 1e-9)
        return Math.abs(value - part.answer.value) <= tolerance
          ? []
          : [
              `${where}: followUp gives ${Math.round(value * 1e9) / 1e9}, answer is ${part.answer.value}`,
            ]
      } catch (err) {
        return [`${where}: ${(err as Error).message}`]
      }
    }),
  )
}
