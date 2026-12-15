import { followUpProblems } from '../followUp'
import { createRestrictedMath } from '../mathScope'
import { exerciseDraftFileSchema, type Exercise } from '../schema'
import {
  renderText,
  singlePlaceholder,
  texCoef,
  texFraction,
  texNumber,
  texSigned,
  texParen,
  texSignedTerm,
  texSignedTimes,
  texTimes,
} from './format'
import {
  exerciseTemplateSchema,
  type ExerciseTemplate,
  type TemplateLevel,
  type TemplatePart,
  type TemplateStep,
} from './schema'

type TemplateAnswer = NonNullable<TemplateLevel['answer']>
type TemplateSolution = NonNullable<TemplateLevel['solution']>

// Restricted mathjs instance (see mathScope.ts) plus text helpers for placeholders (return LaTeX
// strings): tex(2.5) → "2{,}5", frac(8/3) → "\frac{8}{3}", signed(-3) → "- 3" (for building terms
// like "x {{signed(b)}}"), coef(1) → "", coef(-1) → "-", times(a, x) → coefficient times value
// without "1 \cdot", signedTerm(a, "x") → "+ 3x" / "- x".
const math = createRestrictedMath({
  tex: (x: number) => texNumber(x),
  frac: (x: number) => texFraction(x),
  signed: (x: number) => texSigned(x),
  coef: (a: number) => texCoef(a),
  times: (a: number, x: number) => texTimes(a, x),
  signedTerm: (a: number, variable: string) => texSignedTerm(a, variable),
  signedTimes: (a: number, x: number) => texSignedTimes(a, x),
  paren: (x: number) => texParen(x),
})
const evaluateExpr = math.evaluate
type Scope = Record<string, unknown>

/** Deterministic PRNG (mulberry32) so the same seed always yields the same exercises. */
export function createRandom(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7)

function sampleParam(spec: TemplateLevel['params'][string], random: () => number): number {
  if ('values' in spec) return spec.values[Math.floor(random() * spec.values.length)]!
  const steps = Math.floor((spec.max - spec.min) / spec.step + 1e-9)
  const value = spec.min + Math.floor(random() * (steps + 1)) * spec.step
  return Math.round(value * 1e9) / 1e9
}

function evaluateIn(scope: Scope) {
  return (expr: string): unknown => {
    try {
      return evaluateExpr(expr, { ...scope })
    } catch (e) {
      throw new Error(`cannot evaluate "${expr}": ${(e as Error).message}`)
    }
  }
}

function renderDiagram(
  node: unknown,
  render: (s: string) => string,
  evaluate: (e: string) => unknown,
): unknown {
  if (typeof node === 'string') {
    const single = singlePlaceholder(node)
    if (!single) return render(node)
    const value = evaluate(single)
    // Round coordinates to avoid float noise like 2.2800000000000002 in stored diagrams.
    return typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : value
  }
  if (Array.isArray(node)) return node.map((n) => renderDiagram(n, render, evaluate))
  if (node && typeof node === 'object') {
    return Object.fromEntries(
      Object.entries(node).map(([k, v]) => [k, renderDiagram(v, render, evaluate)]),
    )
  }
  return node
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

export type GenerateOptions = {
  seed?: number
  /** First running number for exercise keys (`<subtopic>-NNN`). */
  startIndex?: number
  /** Attempts per requested exercise before giving up (constraints/duplicates). */
  maxAttemptsPerExercise?: number
}

/** Generates exercise drafts from a template. Throws on template bugs (failed checks, invalid output). */
export function generateExercises(input: unknown, options: GenerateOptions = {}): Exercise[] {
  const template: ExerciseTemplate = exerciseTemplateSchema.parse(input)
  const seed = options.seed ?? 1
  const maxAttempts = options.maxAttemptsPerExercise ?? 500
  let index = options.startIndex ?? 1
  // Built untyped; the final exerciseDraftFileSchema.parse() is the single source of validity.
  const exercises: Record<string, unknown>[] = []
  const prompts = new Set<string>()
  // Template-level `uniqueBy` dedupes across all levels (e.g. the same Pythagorean triple must not
  // appear as a numeric and again as a multiple-choice exercise). Level-level `uniqueBy` (or none)
  // dedupes within that level only.
  const seenAcrossLevels = new Set<string>()

  for (const level of template.levels) {
    const random = createRandom(seed ^ hash(`${template.id}/${level.id}`))
    const params = { ...template.params, ...level.params }
    const derived = { ...template.derived, ...level.derived }
    const constraints = [...template.constraints, ...level.constraints]
    const uniqueBy = level.uniqueBy ?? template.uniqueBy
    const seen = level.uniqueBy || !template.uniqueBy ? new Set<string>() : seenAcrossLevels
    let produced = 0
    let attempts = 0

    while (produced < level.count) {
      if (++attempts > level.count * maxAttempts) {
        throw new Error(
          `level "${level.id}": only ${produced}/${level.count} distinct exercises possible – widen the parameter ranges or relax constraints`,
        )
      }
      const context = level.contexts[produced % level.contexts.length]!
      const scope: Scope = {}
      for (const [name, spec] of Object.entries(params)) scope[name] = sampleParam(spec, random)
      const sampled = JSON.stringify(scope)

      const evaluate = evaluateIn(scope)
      for (const [name, value] of Object.entries(context.vars ?? {})) {
        if (name in params || name in derived) {
          throw new Error(`level "${level.id}": context var "${name}" clashes with a param/derived`)
        }
        scope[name] = value
      }
      for (const [name, e] of Object.entries(derived)) scope[name] = evaluate(e)
      if (!constraints.every((c) => evaluate(c) === true)) continue

      // Duplicates are detected across all contexts of a level: same numbers in another
      // phrasing are still the same exercise. `uniqueBy` can normalise further (e.g. swapped sides).
      const dedupeKey = uniqueBy ? JSON.stringify(evaluate(uniqueBy)) : sampled
      if (seen.has(dedupeKey)) continue

      for (const check of template.checks) {
        if (evaluate(check) !== true) {
          throw new Error(`template check failed: "${check}" with ${JSON.stringify(scope)}`)
        }
      }

      const render = (t: string) => renderText(t, evaluate)
      const body = level.parts
        ? buildParts(level.parts, level, template, evaluate, render, random)
        : buildSingle(level, template, evaluate, render, random)
      if (!body) continue // e.g. two multiple-choice options rendered identically → redraw
      const prompt = render(context.prompt)
      const exercise = {
        key: `${template.subtopic}-${String(index).padStart(3, '0')}`,
        subtopic: template.subtopic,
        placements: template.placements.map((p) => ({ ...p, difficulty: level.difficulty })),
        prompt,
        diagram:
          context.diagram === undefined
            ? undefined
            : renderDiagram(context.diagram, render, evaluate),
        inspiration: `Generiert aus Vorlage "${template.id}", Stufe "${level.id}", Seed ${seed}. Eigene Formulierung und Zahlen.${level.inspiration ? ` ${level.inspiration}` : ''}`,
        ...body,
      }
      // Same prompt from different parameters (e.g. symmetric swap) counts as duplicate.
      if (prompts.has(prompt)) continue

      seen.add(dedupeKey)
      prompts.add(prompt)
      exercises.push(exercise)
      produced++
      index++
    }
  }

  // Final validation against the regular draft schema (same as hand-written exercises).
  const result = exerciseDraftFileSchema.parse({ exercises }).exercises
  // A follow-up expression that does not reproduce the part's answer is a template bug.
  const problems = followUpProblems(result)
  if (problems.length) throw new Error(`template followUp check failed: ${problems.join('; ')}`)
  return result
}

type Evaluate = (e: string) => unknown
type Render = (t: string) => string

function renderSolution(solution: TemplateSolution, evaluate: Evaluate, render: Render) {
  return {
    steps: solution.steps
      .filter((s) => typeof s === 'string' || !s.when || evaluateWhen(s.when, evaluate))
      .map((s) => renderStep(s, render)),
    result: render(solution.result),
  }
}

/** Answer, solution, hints and skills of a single exercise; null → redraw. */
function buildSingle(
  level: TemplateLevel,
  template: ExerciseTemplate,
  evaluate: Evaluate,
  render: Render,
  random: () => number,
) {
  const answerPart = buildAnswer(level.answer!, level.id, evaluate, render, random)
  if (!answerPart) return null
  return {
    hints: level.hints?.map(render),
    skills: level.skills ?? template.skills,
    solution: renderSolution(level.solution!, evaluate, render),
    ...answerPart,
  }
}

/** Sub-tasks: every part with the same sample; part `skills` replace level/template ones. */
function buildParts(
  parts: readonly TemplatePart[],
  level: TemplateLevel,
  template: ExerciseTemplate,
  evaluate: Evaluate,
  render: Render,
  random: () => number,
) {
  const built = []
  for (const part of parts) {
    const answerPart = buildAnswer(part.answer, level.id, evaluate, render, random)
    if (!answerPart) return null
    built.push({
      ...answerPart,
      prompt: render(part.prompt),
      ...(part.diagram !== undefined && { diagram: renderDiagram(part.diagram, render, evaluate) }),
      solution: renderSolution(part.solution, evaluate, render),
      ...(part.hints && { hints: part.hints.map(render) }),
      skills: part.skills ?? level.skills ?? template.skills,
      ...(part.points !== undefined && { points: part.points }),
      ...(part.dependsOn && { dependsOn: part.dependsOn }),
      ...(part.followUp !== undefined && { followUp: part.followUp }),
    })
  }
  return { type: 'multipart' as const, parts: built }
}

/** Renders every text field of a step; optional fields stay absent (no empty strings). */
function renderStep(step: TemplateStep, render: (t: string) => string) {
  // `math`/`op` are pure LaTeX without `$`: render them in math mode so numbers get `{,}`.
  const renderTex = (t: string) => render(`$${t}$`).slice(1, -1)
  if (typeof step === 'string') return { text: render(step) }
  if ('text' in step) return { text: render(step.text) }
  if ('math' in step) {
    return {
      math: renderTex(step.math),
      ...(step.op !== undefined && { op: renderTex(step.op) }),
      ...(step.note !== undefined && { note: render(step.note) }),
    }
  }
  return { note: render(step.note) }
}

function evaluateWhen(when: string, evaluate: (e: string) => unknown): boolean {
  const value = evaluate(when)
  if (typeof value !== 'boolean') {
    throw new Error(`step condition "${when}" must evaluate to true/false, got ${typeof value}`)
  }
  return value
}

function buildAnswer(
  answer: TemplateAnswer,
  levelId: string,
  evaluate: Evaluate,
  render: Render,
  random: () => number,
) {
  if (answer.type === 'numeric') {
    const value = evaluate(answer.value)
    const tolerance = evaluate(answer.tolerance)
    if (typeof value !== 'number' || typeof tolerance !== 'number') {
      throw new Error(`level "${levelId}": numeric answer/tolerance must evaluate to numbers`)
    }
    // Strip float noise (208.07999999999998 → 208.08) before storing the reference answer.
    const clean = (n: number) => Math.round(n * 1e9) / 1e9
    return {
      type: 'numeric' as const,
      answer: { value: clean(value), tolerance: clean(tolerance), unit: answer.unit },
    }
  }
  if (answer.type === 'handwritten') {
    return { type: 'handwritten' as const, answer: { rubric: answer.rubric.map(render) } }
  }
  const correct = render(answer.correct)
  const distractors = answer.distractors.map(render)
  const options = shuffle([correct, ...distractors], random)
  // Duplicate options are a property of this sample, not a template bug → caller redraws.
  if (new Set(options).size !== options.length) return null
  return {
    type: 'multiple_choice' as const,
    answer: { options, correct: [options.indexOf(correct)] },
  }
}
