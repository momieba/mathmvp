import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Difficulty, ExerciseType, LearningStage } from '@/features/content/enums'
import type { Diagram, SolutionStep } from '@/features/exercises/schema'
import { SKILL_MODEL_KEY } from '@/features/skills/api'
import { supabase } from '@/lib/supabase'
import { HANDWRITING_ENABLED } from './config'
import type { SubtopicRef, VideoRef } from './recommendations'
import { computeScore, groupRuns, type AttemptRow } from './score'

export type SubtopicSummary = {
  id: string
  slug: string
  title: string
  stage: LearningStage
  sortOrder: number
}

export type MyTopic = {
  id: string
  slug: string
  title: string
  description: string
  addedAt: string
  subtopics: SubtopicSummary[]
}

export type SubtopicProgress = { score: number; attemptCount: number; recentExerciseIds: string[] }

/** One part of a sub-task exercise as the student sees it (labels a), b), … from the position). */
export type PartPresentation = {
  type: 'numeric' | 'multiple_choice' | 'handwritten'
  prompt: string
  diagram?: Diagram
  /** Bewertungseinheiten of the part. */
  points: number
  /** Indices of earlier parts whose result this part uses. */
  dependsOn?: number[]
  unit?: string
  options?: string[]
  multi?: boolean
}

/** Exercise as the student sees it (no answer/solution – those stay on the server). */
export type PracticeExercise = {
  id: string
  type: ExerciseType
  prompt: string
  diagram: Diagram | null
  presentation: { unit?: string; options?: string[]; multi?: boolean; parts?: PartPresentation[] }
  difficulty: Difficulty
  subtopicId?: string
  /** Basis-skill tags (for the adaptive selection; reveal no solution). */
  skills?: { skillId: string; weight: number }[]
  /** Sub-task exercise (selection rule: only from 40 points on). */
  multipart?: boolean
}

export type SubmitResult = {
  correct: boolean
  answer: {
    value?: number
    unit?: string
    tolerance?: number
    options?: string[]
    correct?: number[]
  }
  solution: { steps: SolutionStep[]; result: string }
}

const keys = {
  myTopics: ['my-topics'] as const,
  progress: ['progress'] as const,
  search: (q: string) => ['topic-search', q] as const,
  subtopic: (slug: string) => ['subtopic', slug] as const,
  topic: (slug: string) => ['topic', slug] as const,
  exercises: (subtopicId: string) => ['exercises', subtopicId] as const,
  prerequisites: (ids: string[]) => ['prerequisites', ...ids] as const,
  videos: (ids: string[]) => ['videos', ...ids] as const,
}

export function useMyTopics() {
  return useQuery({
    queryKey: keys.myTopics,
    queryFn: async (): Promise<MyTopic[]> => {
      const { data, error } = await supabase
        .from('student_topics')
        .select(
          'added_at, topics(id, slug, title, description, subtopics(id, slug, title, stage, sort_order))',
        )
        .order('added_at')
      if (error) throw error
      return data.flatMap((row) =>
        row.topics
          ? [
              {
                id: row.topics.id,
                slug: row.topics.slug,
                title: row.topics.title,
                description: row.topics.description,
                addedAt: row.added_at,
                subtopics: row.topics.subtopics
                  .map((s) => ({
                    id: s.id,
                    slug: s.slug,
                    title: s.title,
                    stage: s.stage,
                    sortOrder: s.sort_order,
                  }))
                  .sort((a, b) => a.sortOrder - b.sortOrder),
              },
            ]
          : [],
      )
    },
  })
}

/**
 * Score per subtopic, computed from the last 15 goes at an exercise (view my_recent_attempts: the
 * parts of a sub-task exercise share a run_id and count as one entry with partial credit).
 */
export function useProgress() {
  return useQuery({
    queryKey: keys.progress,
    queryFn: async (): Promise<Map<string, SubtopicProgress>> => {
      const { data, error } = await supabase
        .from('my_recent_attempts')
        .select('subtopic_id, exercise_id, correct, created_at, run_id, weight')
        .order('created_at', { ascending: true })
      if (error) throw error
      const bySubtopic = new Map<string, AttemptRow[]>()
      for (const a of data) {
        if (!a.subtopic_id || !a.exercise_id || a.correct === null) continue
        const list = bySubtopic.get(a.subtopic_id) ?? []
        list.push({
          correct: a.correct,
          exerciseId: a.exercise_id,
          runId: a.run_id,
          weight: Number(a.weight ?? 1),
        })
        bySubtopic.set(a.subtopic_id, list)
      }
      return new Map(
        [...bySubtopic].map(([id, rows]) => {
          const runs = groupRuns(rows)
          return [
            id,
            {
              score: computeScore(runs),
              attemptCount: runs.length,
              recentExerciseIds: runs.map((a) => a.exerciseId).reverse(),
            },
          ]
        }),
      )
    },
  })
}

export function useTopicSearch(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: keys.search(q),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('search_topics', { p_query: q })
      if (error) throw error
      return data
    },
  })
}

export function useAddTopic() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (topicId: string) => {
      const { error } = await supabase.from('student_topics').insert({ topic_id: topicId })
      if (error && error.code !== '23505') throw error // already added → fine
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.myTopics }),
  })
}

export function useRemoveTopic() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (topicId: string) => {
      const { error } = await supabase.from('student_topics').delete().eq('topic_id', topicId)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.myTopics }),
  })
}

export type TopicDetail = Omit<MyTopic, 'addedAt'>

/** One topic with its learning path (also for topics not in "Meine Themen"). */
export function useTopic(slug: string) {
  return useQuery({
    queryKey: keys.topic(slug),
    queryFn: async (): Promise<TopicDetail | null> => {
      const { data, error } = await supabase
        .from('topics')
        .select('id, slug, title, description, subtopics(id, slug, title, stage, sort_order)')
        .eq('slug', slug)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      return {
        id: data.id,
        slug: data.slug,
        title: data.title,
        description: data.description,
        subtopics: data.subtopics
          .map((s) => ({
            id: s.id,
            slug: s.slug,
            title: s.title,
            stage: s.stage,
            sortOrder: s.sort_order,
          }))
          .sort((a, b) => a.sortOrder - b.sortOrder),
      }
    },
  })
}

/** Prerequisites per subtopic (may lie in other topics), keyed by the dependent subtopic. */
export function usePrerequisites(subtopicIds: readonly string[]) {
  const ids = [...subtopicIds].sort()
  return useQuery({
    queryKey: keys.prerequisites(ids),
    enabled: ids.length > 0,
    queryFn: async (): Promise<Map<string, SubtopicRef[]>> => {
      const { data, error } = await supabase
        .from('subtopic_prerequisites')
        .select(
          'subtopic_id, prerequisite:subtopics!subtopic_prerequisites_prerequisite_id_fkey(id, slug, title)',
        )
        .in('subtopic_id', ids)
      if (error) throw error
      const map = new Map<string, SubtopicRef[]>()
      for (const row of data) {
        if (!row.prerequisite) continue
        map.set(row.subtopic_id, [...(map.get(row.subtopic_id) ?? []), row.prerequisite])
      }
      return map
    },
  })
}

/** Published videos per subtopic (RLS only returns published ones), explanation videos first. */
export function usePublishedVideos(subtopicIds: readonly string[]) {
  const ids = [...subtopicIds].sort()
  return useQuery({
    queryKey: keys.videos(ids),
    enabled: ids.length > 0,
    queryFn: async (): Promise<Map<string, VideoRef[]>> => {
      const { data, error } = await supabase
        .from('videos')
        .select('subtopic_id, title, url, format, sort_order')
        .in('subtopic_id', ids)
        .eq('status', 'published')
        .order('sort_order')
      if (error) throw error
      const map = new Map<string, VideoRef[]>()
      const ordered = [...data].sort(
        (a, b) => Number(a.format !== 'explainer') - Number(b.format !== 'explainer'),
      )
      for (const v of ordered) {
        if (!v.url) continue
        map.set(v.subtopic_id, [...(map.get(v.subtopic_id) ?? []), { title: v.title, url: v.url }])
      }
      return map
    },
  })
}

export function useSubtopic(slug: string) {
  return useQuery({
    queryKey: keys.subtopic(slug),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('subtopics')
        .select('id, slug, title, description, stage, learning_goals, topics(slug, title)')
        .eq('slug', slug)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })
}

/** Exercise types the app can take answers for (practice and exam). */
export const answerableTypes: ExerciseType[] = HANDWRITING_ENABLED
  ? ['numeric', 'multiple_choice', 'handwritten']
  : ['numeric', 'multiple_choice']

/** Practice also takes sub-task exercises (the exam does not yet: stage 5 of the sub-task spec). */
export const practiceTypes: ExerciseType[] = [...answerableTypes, 'multipart']

export const EXERCISE_COLUMNS =
  'id, subtopic_id, type, prompt, diagram, presentation, exercise_placements(difficulty), exercise_skills(skill_id, weight)' as const

export function toPracticeExercise(e: {
  id: string
  subtopic_id?: string
  type: ExerciseType
  prompt: string
  diagram: unknown
  presentation: unknown
  exercise_placements: { difficulty: Difficulty }[]
  exercise_skills?: { skill_id: string; weight: number }[]
}): PracticeExercise {
  return {
    id: e.id,
    type: e.type,
    prompt: e.prompt,
    diagram: (e.diagram as Diagram | null) ?? null,
    presentation: (e.presentation ?? {}) as PracticeExercise['presentation'],
    difficulty: e.exercise_placements[0]?.difficulty ?? 'mittel',
    subtopicId: e.subtopic_id,
    multipart: e.type === 'multipart',
    skills: e.exercise_skills?.map((t) => ({ skillId: t.skill_id, weight: Number(t.weight) })),
  }
}

/** Published exercises of a subtopic that the practice page can show. */
export function usePracticeExercises(subtopicId: string | undefined) {
  return useQuery({
    queryKey: keys.exercises(subtopicId ?? ''),
    enabled: !!subtopicId,
    queryFn: async (): Promise<PracticeExercise[]> => {
      const { data, error } = await supabase
        .from('exercises')
        .select(EXERCISE_COLUMNS)
        .eq('subtopic_id', subtopicId!)
        .eq('status', 'published')
        .in('type', practiceTypes)
      if (error) throw error
      return data.map(toPracticeExercise)
    },
  })
}

export function useSubmitAnswer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (args: {
      exerciseId: string
      answer: { value?: string; selected?: number[] }
    }) => {
      const { data, error } = await supabase.rpc('submit_answer', {
        p_exercise_id: args.exerciseId,
        p_answer: args.answer,
      })
      if (error) throw error
      return data as unknown as SubmitResult
    },
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.progress }),
        qc.invalidateQueries({ queryKey: SKILL_MODEL_KEY }),
      ]),
  })
}

export type StepVerdict = 'correct' | 'incorrect' | 'unclear'
export type UnreadableReason = 'empty' | 'illegible' | 'off_topic' | 'photo_quality'

export type GradedStep = {
  studentWork: string
  verdict: StepVerdict
  comment: string
  referenceStep: number | null
  /** Incorrect steps: [ymin, xmin, ymax, xmax] (0–1000) of the mistake in the submitted image. */
  box?: [number, number, number, number] | null
}

export type Presentation = { tidy: boolean; comment: string }

/** Response of the grade-handwriting Edge Function. */
export type HandwritingResult =
  | {
      status: 'graded'
      correct: boolean
      steps: GradedStep[]
      final: {
        studentValue: string | null
        verdict: 'correct' | 'incorrect' | 'missing'
        comment: string
      }
      summary: string
      /** Tidiness of the writing (never affects correct/points); `tidy: false` shows a yellow tip. */
      presentation?: Presentation | null
      answer: SubmitResult['answer']
      solution: SubmitResult['solution']
    }
  | { status: 'unreadable'; reason: UnreadableReason }

const GRADING_TIMEOUT_MS = 60_000

/** Sends the drawn or photographed solution to the grade-handwriting Edge Function. The image is never stored. */
export function useGradeHandwriting() {
  const qc = useQueryClient()
  return useMutation({
    gcTime: 0, // the request variables contain the image: do not keep them in the MutationCache
    mutationFn: async (args: {
      exerciseId: string
      image: string
      kind: 'drawing' | 'photo'
      /** Sub-task exercise: the part and the run of this go. */
      part?: { index: number; runId: string }
    }) => {
      const { data, error } = await supabase.functions.invoke<HandwritingResult>(
        'grade-handwriting',
        {
          body: {
            exerciseId: args.exerciseId,
            image: args.image,
            kind: args.kind,
            ...(args.part && { partIndex: args.part.index, runId: args.part.runId }),
          },
          timeout: GRADING_TIMEOUT_MS,
        },
      )
      if (error) {
        // Edge Function errors carry a JSON body with a user-facing message.
        const ctx = (error as { context?: Response }).context
        const message = ctx
          ? ((await ctx.json().catch(() => null)) as { error?: string } | null)?.error
          : null
        throw new Error(message ?? gradingFallbackMessage)
      }
      return data!
    },
    onSuccess: (result) => {
      if (result.status === 'graded')
        return Promise.all([
          qc.invalidateQueries({ queryKey: keys.progress }),
          qc.invalidateQueries({ queryKey: SKILL_MODEL_KEY }),
        ])
    },
  })
}

export const gradingFallbackMessage =
  'Die Korrektur hat nicht geantwortet. Prüf deine Verbindung und gib deine Lösung noch einmal ab – deine Eingabe bleibt erhalten.'

/** Next static hint (of a part with `partIndex`); null = no more hints. Counts as help. */
export async function fetchHint(
  exerciseId: string,
  index: number,
  partIndex?: number,
): Promise<string | null> {
  const { data, error } =
    partIndex === undefined
      ? await supabase.rpc('get_hint', { p_exercise_id: exerciseId, p_index: index })
      : await supabase.rpc('get_part_hint', {
          p_exercise_id: exerciseId,
          p_part: partIndex,
          p_index: index,
        })
  if (error) throw error
  return data
}

/**
 * Answers one part of a sub-task exercise (`{ skipped: true }` = "Lösung zeigen", counts as wrong).
 * `runId` groups the parts of one go at the exercise. Returns only this part's answer and solution.
 */
export function useSubmitPart() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (args: {
      exerciseId: string
      partIndex: number
      runId: string
      answer: { value?: string; selected?: number[]; skipped?: boolean }
    }) => {
      const { data, error } = await supabase.rpc('submit_part_answer', {
        p_exercise_id: args.exerciseId,
        p_part: args.partIndex,
        p_answer: args.answer,
        p_run_id: args.runId,
      })
      if (error) throw error
      return data as unknown as SubmitResult
    },
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.progress }),
        qc.invalidateQueries({ queryKey: SKILL_MODEL_KEY }),
      ]),
  })
}

// --- Help: "Wo hänge ich?" (step-hint) and revealing single steps ------------------------------

/** Response of the step-hint Edge Function (never contains solution content). */
export type StepHintResult =
  | {
      status: 'hint'
      /** Number of the revealable step (1-based, "Schritt n anzeigen"). */
      targetStep: number
      /** Raw index in solution.steps for revealSolutionStep. */
      revealIndex: number
      onReferencePath: boolean
      lastStep: { verdict: StepVerdict; comment: string; box: GradedStep['box'] } | null
      hint: string
    }
  | { status: 'finished' }
  | { status: 'no_work' }
  | { status: 'unreadable'; reason: UnreadableReason }

const STEP_HINT_TIMEOUT_MS = 30_000

export const stepHintFallbackMessage =
  'Die Hilfe hat nicht geantwortet. Nimm so lange die normalen Hinweise.'

/**
 * Asks the step-hint Edge Function about the unfinished working. Plain function (no mutation):
 * the image must not stay in a cache. Throws an Error with a user-facing message.
 */
export async function requestStepHint(args: {
  exerciseId: string
  image: string
  kind: 'drawing' | 'photo'
  partIndex?: number
  previousHints: string[]
}): Promise<StepHintResult> {
  const { data, error } = await supabase.functions.invoke<StepHintResult>('step-hint', {
    body: args,
    timeout: STEP_HINT_TIMEOUT_MS,
  })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const message = ctx
      ? ((await ctx.json().catch(() => null)) as { error?: string } | null)?.error
      : null
    throw new Error(message ?? stepHintFallbackMessage)
  }
  return data!
}

export type RevealedStep = {
  /** Raw index of the revealed step (preceding notes come with it). */
  index: number
  steps: SolutionStep[]
  /** The last revealable step: the result comes with it. */
  last: boolean
  result?: string
}

/** Reveals one step of the model solution (counts as help); null if not possible (e.g. exam). */
export async function revealSolutionStep(
  exerciseId: string,
  step: number,
  partIndex?: number,
): Promise<RevealedStep | null> {
  const { data, error } = await supabase.rpc('reveal_solution_step', {
    p_exercise_id: exerciseId,
    p_step: step,
    ...(partIndex !== undefined && { p_part_index: partIndex }),
  })
  if (error) throw error
  return (data as unknown as RevealedStep | null) ?? null
}
