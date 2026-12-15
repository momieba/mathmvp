import { z } from 'zod'
import { difficultySchema, type ExerciseType } from '../content/enums'
import { placementKeySchema, slugSchema } from '../curriculum/schema'

export {
  difficultySchema,
  exerciseTypeSchema,
  type Difficulty,
  type ExerciseType,
} from '../content/enums'

/**
 * Text fields are Markdown with inline LaTeX in `$…$` and display LaTeX in `$$…$$` (rendered via KaTeX).
 */
const richText = z.string().min(1)

/** Difficulty is relative to the placement: the same exercise can be "schwer" in grade 8 and "leicht" in grade 10. */
export const exercisePlacementSchema = placementKeySchema.extend({ difficulty: difficultySchema })

// --- Diagrams are stored as data, not images, so they stay editable and render crisply. ---

const pointSchema = z.tuple([z.number(), z.number()])
const rangeSchema = z.tuple([z.number(), z.number()])

export const diagramSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('function_plot'),
    xRange: rangeSchema,
    yRange: rangeSchema,
    /** Expressions in mathjs syntax, e.g. "0.5*x^2 - 3". */
    functions: z.array(z.object({ expr: z.string().min(1), label: z.string().optional() })).min(1),
    points: z.array(z.object({ at: pointSchema, label: z.string().optional() })).optional(),
  }),
  z.object({
    kind: z.literal('geometry'),
    points: z.record(z.string(), pointSchema),
    segments: z.array(z.tuple([z.string(), z.string()])).optional(),
    polygons: z.array(z.array(z.string()).min(3)).optional(),
    circles: z.array(z.object({ center: z.string(), radius: z.number().positive() })).optional(),
    labels: z.array(z.object({ at: pointSchema, text: z.string() })).optional(),
    /** Right-angle markers, given as the vertex name of the angle. */
    rightAngles: z.array(z.string()).optional(),
  }),
  z.object({
    kind: z.literal('table'),
    header: z.array(z.string()).min(1),
    rows: z.array(z.array(z.string())).min(1),
  }),
])
export type Diagram = z.infer<typeof diagramSchema>

// --- Answer formats per exercise type ---

const answerSchemas = {
  multiple_choice: z.object({
    options: z.array(richText).min(2).max(6),
    /** Indices into `options`; more than one allows multi-select. */
    correct: z.array(z.int().nonnegative()).min(1),
  }),
  numeric: z.object({
    value: z.number(),
    tolerance: z.number().nonnegative().default(0),
    unit: z.string().optional(),
  }),
  term: z.object({
    /** Reference solution in mathjs syntax; checked for equivalence, not string equality. */
    expression: z.string().min(1),
    variables: z.array(z.string().min(1)).min(1),
  }),
  matching: z.object({
    left: z.array(richText).min(2),
    right: z.array(richText).min(2),
    /** Pairs of [leftIndex, rightIndex]. */
    pairs: z.array(z.tuple([z.int().nonnegative(), z.int().nonnegative()])).min(1),
  }),
  cloze: z.object({
    /** One entry per gap marker `{{1}}`, `{{2}}`, … in the prompt. */
    gaps: z.array(z.object({ accepted: z.array(z.string().min(1)).min(1) })).min(1),
  }),
  true_false: z.object({
    statements: z.array(z.object({ text: richText, correct: z.boolean() })).min(1),
  }),
  ordering: z.object({
    /** Items in the correct order; the app shuffles them. */
    items: z.array(richText).min(2),
  }),
  handwritten: z.object({
    /** Self-check criteria shown next to the model solution. */
    rubric: z.array(richText).min(1),
  }),
  // `satisfies` + excess-property check: exactly one answer schema per exercise type
  // (multipart has no answer of its own – its parts have).
} as const satisfies Record<Exclude<ExerciseType, 'multipart'>, z.ZodType>

/**
 * Solution step, three shapes (all strict, so typos in field names are caught):
 * - `{ text }`: free text (legacy and still valid) – shown as a numbered step.
 * - `{ math, op?, note? }`: one line on the "blackboard": equation (LaTeX without `$`), the
 *   operation behind the vertical bar (`"+9"`, `":3"`, `"\\cdot 2"`) and a handwritten note.
 * - `{ note }`: note only, e.g. the introduction above the calculation.
 * `note` is Markdown with `$…$`. See docs/specs/2026-11-26-loesungsschema.md.
 */
const textStepSchema = z.strictObject({ text: richText, diagram: diagramSchema.optional() })
const mathStepSchema = z.strictObject({
  math: z.string().min(1).max(500),
  op: z.string().min(1).max(80).optional(),
  note: z.string().min(1).max(600).optional(),
  diagram: diagramSchema.optional(),
})
const noteStepSchema = z.strictObject({
  note: z.string().min(1).max(600),
  diagram: diagramSchema.optional(),
})
export const solutionStepSchema = z.union([textStepSchema, mathStepSchema, noteStepSchema])
export type SolutionStep = z.infer<typeof solutionStepSchema>

/** Structured steps (blackboard layout) as opposed to free-text steps. */
export const isBoardStep = (step: SolutionStep): boolean => !('text' in step)

const solutionSchema = z.object({
  steps: z.array(solutionStepSchema).min(1),
  /** Short final result as shown to the student. */
  result: richText,
})

/**
 * Basis-skill tag of an exercise (slug from drafts/skills/catalog.json). Weight: 1 = core of the
 * exercise (impossible without the skill), 0.5 = essential intermediate step, 0.25 = occurs on the
 * side. The exercise's own subtopic is implicitly the topic skill and is never tagged.
 */
export const SKILL_TAG_WEIGHTS = [1, 0.5, 0.25] as const
export const MAX_SKILL_TAGS = 4
export const skillTagSchema = z.object({
  skill: slugSchema,
  weight: z.union([z.literal(1), z.literal(0.5), z.literal(0.25)]),
})
export type SkillTag = z.infer<typeof skillTagSchema>

/** At most 4 tags, each skill once. Shared by exercises and templates. */
export const skillTagsSchema = z
  .array(skillTagSchema)
  .max(MAX_SKILL_TAGS)
  .refine((tags) => new Set(tags.map((t) => t.skill)).size === tags.length, 'duplicate skill tag')

const baseExerciseSchema = z.object({
  /** Stable key for upserts, e.g. "pythagoras-hypotenuse-berechnen-003". */
  key: slugSchema,
  subtopic: slugSchema,
  placements: z.array(exercisePlacementSchema).min(1),
  prompt: richText,
  diagram: diagramSchema.optional(),
  hints: z.array(richText).optional(),
  solution: solutionSchema,
  /** Basis-skill tags (see `skillTagSchema`); required, `[]` = deliberately none. */
  skills: skillTagsSchema,
  /**
   * Copyright trail: which kind of textbook exercise served as a model and what was changed.
   * Never a verbatim copy — see .claude/agents/exercise-author.md.
   */
  inspiration: z.string().min(1),
})

const variant = <T extends Exclude<ExerciseType, 'multipart'>>(type: T) =>
  baseExerciseSchema.extend({ type: z.literal(type), answer: answerSchemas[type] })

// --- Sub-tasks (docs/specs/2026-12-15-teilaufgaben.md) ---

/** Types a sub-task can have (the ones the app can answer). */
export const PART_TYPES = ['numeric', 'multiple_choice', 'handwritten'] as const
export const MIN_PARTS = 2
export const MAX_PARTS = 6
/** Assessment units (BE) per part, as in exams. */
export const MAX_PART_POINTS = 10

const partVariant = <T extends (typeof PART_TYPES)[number]>(type: T) =>
  z.strictObject({
    type: z.literal(type),
    prompt: richText,
    diagram: diagramSchema.optional(),
    answer: answerSchemas[type],
    solution: solutionSchema,
    hints: z.array(richText).optional(),
    /** Basis-skill tags of this part (required, `[]` = none); the stem has no tags of its own. */
    skills: skillTagsSchema,
    points: z.int().min(1).max(MAX_PART_POINTS).default(1),
    /** Indices of earlier parts whose result this part uses (0 = a). */
    dependsOn: z.array(z.int().nonnegative()).min(1).optional(),
    /**
     * numeric only: mathjs expression that computes the correct value from the student's values of
     * the `dependsOn` parts, named by their label (`a`, `b`, …), e.g. "round(a * 1.19, 2)". Lets the
     * server accept follow-up errors in exams. Checked against `answer.value` by `followUpProblems`.
     */
    followUp: z.string().min(1).optional(),
  })

export const exercisePartSchema = z.discriminatedUnion('type', [
  partVariant('numeric'),
  partVariant('multiple_choice'),
  partVariant('handwritten'),
])
export type ExercisePart = z.infer<typeof exercisePartSchema>

/** Label of a part by position: 0 → "a". Not stored, so it cannot get out of sync. */
export const partLabel = (index: number) => String.fromCharCode(97 + index)

/** Stem + parts; answer/solution/hints/skills live in the parts (strict: not on the stem). */
const multipartSchema = baseExerciseSchema
  .omit({ hints: true, solution: true, skills: true })
  .extend({
    type: z.literal('multipart'),
    parts: z.array(exercisePartSchema).min(MIN_PARTS).max(MAX_PARTS),
  })
  .strict()

export const exerciseSchema = z
  .discriminatedUnion('type', [
    variant('multiple_choice'),
    variant('numeric'),
    variant('term'),
    variant('matching'),
    variant('cloze'),
    variant('true_false'),
    variant('ordering'),
    variant('handwritten'),
    multipartSchema,
  ])
  .superRefine((ex, ctx) => {
    const issue = (message: string, path: (string | number)[] = ['answer']) =>
      ctx.addIssue({ code: 'custom', message, path })

    switch (ex.type) {
      case 'multiple_choice':
        if (ex.answer.correct.some((i) => i >= ex.answer.options.length))
          issue('correct index out of range')
        break
      case 'multipart':
        ex.parts.forEach((part, i) => {
          const at = (field: string) => ['parts', i, field]
          if (
            part.type === 'multiple_choice' &&
            part.answer.correct.some((c) => c >= part.answer.options.length)
          )
            issue('correct index out of range', at('answer'))
          const deps = part.dependsOn ?? []
          if (deps.some((d) => d >= i))
            issue('dependsOn must name earlier parts only', at('dependsOn'))
          if (new Set(deps).size !== deps.length)
            issue('duplicate dependsOn entry', at('dependsOn'))
          if (part.followUp !== undefined) {
            if (part.type !== 'numeric')
              issue('followUp is only allowed on numeric parts', at('followUp'))
            if (deps.length === 0) issue('followUp needs dependsOn', at('followUp'))
            if (deps.some((d) => d < i && ex.parts[d]!.type !== 'numeric'))
              issue('followUp can only use numeric parts', at('followUp'))
          }
        })
        break
      case 'matching':
        if (
          ex.answer.pairs.some(
            ([l, r]) => l >= ex.answer.left.length || r >= ex.answer.right.length,
          )
        )
          issue('pair index out of range')
        break
      case 'cloze': {
        const markers = new Set([...ex.prompt.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]))
        if (markers.size !== ex.answer.gaps.length)
          issue(
            `prompt has ${markers.size} gap markers but answer has ${ex.answer.gaps.length} gaps`,
          )
        break
      }
    }

    const seen = new Set<string>()
    ex.placements.forEach((p, i) => {
      const k = `${p.state}/${p.schoolType}/${p.grade}`
      if (seen.has(k)) issue(`duplicate placement ${k}`, ['placements', i])
      seen.add(k)
    })
  })
export type Exercise = z.infer<typeof exerciseSchema>
/** Exercise without sub-tasks (own answer/solution/hints/skills). */
export type SingleExercise = Exclude<Exercise, { type: 'multipart' }>
export type MultipartExercise = Extract<Exercise, { type: 'multipart' }>
export const isMultipart = (e: Exercise): e is MultipartExercise => e.type === 'multipart'

/** Output format of the exercise-author agent (drafts/exercises/*.json). */
export const exerciseDraftFileSchema = z
  .object({ exercises: z.array(exerciseSchema).min(1) })
  .superRefine((file, ctx) => {
    const keys = new Set<string>()
    file.exercises.forEach((ex, i) => {
      if (keys.has(ex.key))
        ctx.addIssue({ code: 'custom', message: `duplicate key ${ex.key}`, path: ['exercises', i] })
      keys.add(ex.key)
    })
  })
export type ExerciseDraftFile = z.infer<typeof exerciseDraftFileSchema>
