import { z } from 'zod'
import { slugSchema } from '../curriculum/schema'
import { diagramSchema, solutionStepSchema } from '../exercises/schema'

/**
 * Lesson page of one subtopic: what a student reads *before* practising. Single source for the
 * format (drafts/lessons/<subtopic-slug>.json, import, app, lesson-author agent).
 *
 * All text fields are Markdown with inline LaTeX in `$…$` (rendered via KaTeX). Strict objects, so
 * typos in field names are caught. Lengths keep the page readable in 2–3 minutes.
 */
const text = (max: number) => z.string().trim().min(1).max(max)

export const LESSON_LIMITS = {
  intro: 600,
  explanation: 1800,
  rule: 400,
  examplePrompt: 600,
  exampleResult: 300,
  mistake: 300,
  source: 300,
  exampleSteps: 12,
} as const

export const lessonExampleSchema = z.strictObject({
  prompt: text(LESSON_LIMITS.examplePrompt),
  diagram: diagramSchema.optional(),
  /** Worked solution, same step types as exercises (blackboard format `{ math, op?, note? }` / `{ note }`). */
  solution: z.strictObject({
    steps: z.array(solutionStepSchema).min(1).max(LESSON_LIMITS.exampleSteps),
    result: text(LESSON_LIMITS.exampleResult),
  }),
})
export type LessonExample = z.infer<typeof lessonExampleSchema>

/** Lesson without the subtopic reference – this is what the database column `content` holds. */
export const lessonContentSchema = z.strictObject({
  /** 2–4 sentences: what, why, link to prior knowledge. */
  intro: text(LESSON_LIMITS.intro),
  /** Short step-by-step explanation (about 150 words at most). */
  explanation: text(LESSON_LIMITS.explanation),
  diagram: diagramSchema.optional(),
  /** The one rule to remember (1–3 sentences); shown highlighted. */
  rule: text(LESSON_LIMITS.rule),
  examples: z.array(lessonExampleSchema).min(1).max(2),
  /** Typical mistakes, each with the right thought ("Nicht …, sondern …"). */
  mistakes: z.array(text(LESSON_LIMITS.mistake)).min(2).max(4),
  /** Copyright trail: what served as orientation (abstract, no quotes) – see lesson-author. */
  source: text(LESSON_LIMITS.source),
})
export type LessonContent = z.infer<typeof lessonContentSchema>

export const lessonSchema = lessonContentSchema.extend({ subtopic: slugSchema })
export type Lesson = z.infer<typeof lessonSchema>

/** Splits a draft into the subtopic slug and the stored content. */
export function splitLesson(lesson: Lesson): { subtopic: string; content: LessonContent } {
  const { subtopic, ...content } = lesson
  return { subtopic, content }
}

/** Draft files are named after their subtopic; returns a message if the name does not match. */
export function lessonFileProblem(fileName: string, lesson: Lesson): string | null {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.json$/, '')
  return base === lesson.subtopic
    ? null
    : `file name "${base}.json" does not match subtopic "${lesson.subtopic}"`
}
