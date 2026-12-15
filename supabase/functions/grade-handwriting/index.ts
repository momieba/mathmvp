// Grades a handwritten solution (drawing from the canvas, later also photos) step by step against
// the reference solution, records the attempt and returns the correction + the model solution.
// The image is only forwarded to the model and never stored or logged.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   GRADING_PROVIDER (optional)        adapter name: `gemini-developer` (default) or `anthropic`
//   GEMINI_API_KEY                     API key of the provider `gemini-developer`
//   GEMINI_MODEL (optional)            model id, default see DEFAULT_MODELS
//   ANTHROPIC_API_KEY                  API key of the provider `anthropic` (Claude API)
//   ANTHROPIC_MODEL (optional)         model id, default `claude-opus-5-5` (cheaper: claude-sonnet-5-5, claude-haiku-5-5)
//   ANTHROPIC_FALLBACKS (optional)     `off` disables the server-side refusal fallback
//   GRADING_LIMIT_PER_MINUTE / _PER_DAY / _GLOBAL_PER_DAY (optional) defaults 6 / 80 / 3000, 0 = off
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the runtime.
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0'
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  GRADABLE_TYPES,
  buildPrompt,
  buildSkillOptions,
  detectImageMime,
  errorSkills,
  evaluateFeedback,
  parseLimits,
  partLabel,
  stripDataUrl,
  type PartContext,
} from '../_shared/grading.ts'
import { retryAfter, takeQuota, type QuotaClient } from '../_shared/edge.ts'
import { ProviderError, gradeWithModel, type AnthropicSdk } from '../_shared/provider.ts'

const DEFAULT_MODELS: Record<string, { keyEnv: string; modelEnv: string; model: string }> = {
  'gemini-developer': {
    keyEnv: 'GEMINI_API_KEY',
    modelEnv: 'GEMINI_MODEL',
    model: 'gemini-3.1-flash-lite',
  },
  anthropic: { keyEnv: 'ANTHROPIC_API_KEY', modelEnv: 'ANTHROPIC_MODEL', model: 'claude-opus-5-5' },
}
// Claude SDK handed to the provider adapter (the adapter itself stays free of `npm:` imports).
const anthropicSdk: AnthropicSdk = {
  createClient: (options) =>
    new Anthropic(options) as unknown as ReturnType<AnthropicSdk['createClient']>,
  errors: {
    APIError: Anthropic.APIError,
    APIUserAbortError: Anthropic.APIUserAbortError,
    APIConnectionTimeoutError: Anthropic.APIConnectionTimeoutError,
    RateLimitError: Anthropic.RateLimitError,
  },
}
const MAX_IMAGE_BASE64 = 2_000_000 // base64 length limit
const MAX_BODY_BYTES = 2_100_000
const MINUTE = 60_000
const EXAM_GRACE_MS = MINUTE // keep in sync with private.exam_grace()

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', ...headers },
  })

const limitMessages = {
  minute: 'Zu viele Korrekturen in kurzer Zeit. Warte eine Minute und gib dann noch einmal ab.',
  day: 'Du hast heute viele Lösungen korrigieren lassen und das Tageslimit erreicht. Üb morgen weiter oder nimm in der Zwischenzeit Aufgaben mit Auswahlantworten.',
  global:
    'Die Korrektur ist heute sehr gefragt und gerade ausgelastet. Versuch es morgen noch einmal.',
} as const

// Etappe 4 swaps this for `record_graded_attempt` (hint credit); until then the function inserts
// the attempt itself with the service role.
type Admin = ReturnType<typeof createClient>
async function recordGradedAttempt(
  admin: Admin,
  args: {
    userId: string
    exerciseId: string
    subtopicId: string
    correct: boolean
    answer: Record<string, unknown>
    feedback: Record<string, unknown>
    /** Part of a sub-task exercise: index, run of this go, share of its points. */
    part?: { index: number; runId: string; weight: number }
  },
) {
  const { data, error } = await admin
    .from('attempts')
    .insert({
      user_id: args.userId,
      exercise_id: args.exerciseId,
      subtopic_id: args.subtopicId,
      correct: args.correct,
      answer: args.answer,
      feedback: args.feedback,
      ...(args.part && {
        part_index: args.part.index,
        run_id: args.part.runId,
        weight: args.part.weight,
      }),
    })
    .select('id')
    .single()
  return { id: data?.id as string | undefined, error }
}

type SkillRow = {
  id: string
  slug: string
  title: string
  description: string
  parent_id: string | null
}

/**
 * Skills a wrong step may be assigned to: the subtopic plus the exercise's tagged basis skills and
 * their parents (no student data). Failures only mean "no skill rule" – grading goes on.
 */
async function loadSkillOptions(
  admin: Admin,
  exercise: { id: string; subtopic_id: string },
  partIndex: number | null,
) {
  const { data: subtopic } = await admin
    .from('subtopics')
    .select('slug, title, description')
    .eq('id', exercise.subtopic_id)
    .maybeSingle()
  if (!subtopic) return []
  // Sub-task exercises: only the tags of the graded part.
  const { data: tagRows, error } =
    partIndex === null
      ? await admin.from('exercise_skills').select('skill_id').eq('exercise_id', exercise.id)
      : await admin
          .from('exercise_part_skills')
          .select('skill_id')
          .eq('exercise_id', exercise.id)
          .eq('part_index', partIndex)
  if (error) console.error('exercise skill tags load failed', error.message)
  const ids: string[] = (tagRows ?? []).map((r: { skill_id: string }) => r.skill_id)
  let tags: { skill: SkillRow; parent: SkillRow | null }[] = []
  if (ids.length) {
    const { data: skills } = await admin
      .from('skills')
      .select('id, slug, title, description, parent_id')
      .in('id', ids)
    const rows = (skills ?? []) as SkillRow[]
    const parentIds = [...new Set(rows.flatMap((r) => (r.parent_id ? [r.parent_id] : [])))]
    const { data: parentRows } = parentIds.length
      ? await admin
          .from('skills')
          .select('id, slug, title, description, parent_id')
          .in('id', parentIds)
      : { data: [] }
    const parents = (parentRows ?? []) as SkillRow[]
    tags = rows.map((r) => ({
      skill: r,
      parent: parents.find((p) => p.id === r.parent_id) ?? null,
    }))
  }
  return buildSkillOptions(subtopic, tags)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  // Reject oversized bodies before reading them (base64 limit + JSON overhead).
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return json(
      {
        error: 'Das Bild ist zu groß. Versuch es noch einmal mit weniger Inhalt.',
      },
      413,
    )
  }

  const provider = Deno.env.get('GRADING_PROVIDER') ?? 'gemini-developer'
  const providerConfig = DEFAULT_MODELS[provider]
  const apiKey = providerConfig ? Deno.env.get(providerConfig.keyEnv) : undefined
  if (!providerConfig || !apiKey)
    return json({ error: 'Die Korrektur ist nicht eingerichtet.' }, 500)
  const model = Deno.env.get(providerConfig.modelEnv) ?? providerConfig.model

  // --- who is calling? (JWT verified by the platform; resolve the user from it) ---------------
  const userClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
  )
  const { data: userData, error: userError } = await userClient.auth.getUser()
  if (userError || !userData.user) return json({ error: 'Bitte melde dich neu an.' }, 401)
  const userId = userData.user.id

  // --- input ------------------------------------------------------------------------------------
  let body: {
    exerciseId?: unknown
    image?: unknown
    kind?: unknown
    examSessionId?: unknown
    partIndex?: unknown
    runId?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }
  if (typeof body.exerciseId !== 'string' || typeof body.image !== 'string') {
    return json({ error: 'exerciseId and image are required' }, 400)
  }
  const image = stripDataUrl(body.image)
  if (image === '') return json({ error: 'exerciseId and image are required' }, 400)
  const kind = body.kind === 'photo' ? 'photo' : 'drawing'
  const examSessionId = typeof body.examSessionId === 'string' ? body.examSessionId : null
  // Sub-task exercises (practice only): the part to grade and the run of this go.
  const partIndex =
    Number.isInteger(body.partIndex) && (body.partIndex as number) >= 0
      ? (body.partIndex as number)
      : null
  const runId =
    typeof body.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? body.runId : null
  if ((partIndex === null) !== (runId === null) || (partIndex !== null && examSessionId)) {
    return json({ error: 'invalid partIndex/runId' }, 400)
  }
  if (image.length > MAX_IMAGE_BASE64) {
    return json(
      {
        error:
          kind === 'photo'
            ? 'Das Foto ist zu groß. Mach ein neues Foto oder wähl ein kleineres Bild.'
            : 'Das Bild ist zu groß. Schreib etwas kleiner oder lösch Unnötiges.',
      },
      413,
    )
  }
  const mime = detectImageMime(image)
  if (!mime) return json({ error: 'Dieses Bildformat wird nicht unterstützt.' }, 400)

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  // --- exam mode: the session must be the caller's, still open and contain the exercise -----------
  const examOpen = async () => {
    const { data: session } = await admin
      .from('exam_sessions')
      .select('id, exercise_ids, deadline_at, submitted_at')
      .eq('id', examSessionId!)
      .eq('user_id', userId)
      .maybeSingle()
    if (!session) return 'missing' as const
    const over =
      session.submitted_at !== null ||
      Date.now() > new Date(session.deadline_at).getTime() + EXAM_GRACE_MS
    if (over) return 'over' as const
    return session.exercise_ids.includes(body.exerciseId as string)
      ? ('ok' as const)
      : ('missing' as const)
  }
  if (examSessionId) {
    const state = await examOpen()
    if (state === 'missing') return json({ error: 'Diese Prüfung gibt es nicht.' }, 404)
    if (state === 'over') return json({ error: 'Die Prüfungszeit ist abgelaufen.' }, 409)
  }

  // --- rate limit (counts every request, also unreadable ones and failures) -----------------------
  const quota = await takeQuota(
    admin as unknown as QuotaClient,
    userId,
    'grade',
    parseLimits((name) => Deno.env.get(name)),
  )
  if (!quota.ok) {
    if (quota.reason === 'unavailable') {
      return json(
        { error: 'Die Korrektur ist gerade nicht verfügbar. Versuch es gleich noch einmal.' },
        503,
      )
    }
    return json({ error: limitMessages[quota.reason] }, 429, {
      'Retry-After': retryAfter(quota.reason),
    })
  }
  const reqRow = { id: quota.requestId }
  const setOutcome = (outcome: 'graded' | 'unreadable') =>
    admin.from('grading_requests').update({ outcome }).eq('id', reqRow.id)

  // --- exercise + reference solution (service role: solutions are not readable by students) -----
  const { data: exercise } = await admin
    .from('exercises')
    .select('id, subtopic_id, type, prompt, status, presentation')
    .eq('id', body.exerciseId)
    .eq('status', 'published')
    .maybeSingle()
  if (!exercise) return json({ error: 'Diese Aufgabe gibt es nicht.' }, 404)
  const { data: solutionRow } = await admin
    .from('exercise_solutions')
    .select('answer, solution, parts')
    .eq('exercise_id', exercise.id)
    .single()
  if (!solutionRow) return json({ error: 'Zu dieser Aufgabe fehlt die Musterlösung.' }, 500)

  // What is graded: the exercise itself or one part of a sub-task exercise.
  type StoredPart = {
    type?: string
    answer?: unknown
    solution?: { result?: unknown }
    points?: number
    dependsOn?: number[]
  }
  let gradedType: string = exercise.type
  let solution: { answer: unknown; solution: unknown } = solutionRow
  let part: { index: number; runId: string; weight: number } | undefined
  let partContext: PartContext | undefined
  if (exercise.type === 'multipart') {
    const parts = (Array.isArray(solutionRow.parts) ? solutionRow.parts : []) as StoredPart[]
    if (partIndex === null || runId === null || partIndex >= parts.length) {
      return json({ error: 'invalid partIndex' }, 400)
    }
    const current = parts[partIndex]!
    gradedType = String(current.type)
    solution = { answer: current.answer, solution: current.solution }
    const totalPoints = parts.reduce((sum, p) => sum + (p.points ?? 1), 0)
    part = {
      index: partIndex,
      runId,
      weight: Math.round(((current.points ?? 1) / totalPoints) * 1000) / 1000,
    }
    const shown = (exercise.presentation as { parts?: { prompt?: string }[] } | null)?.parts ?? []
    partContext = {
      index: partIndex,
      prompts: parts.map((_, i) => shown[i]?.prompt ?? ''),
      given: (current.dependsOn ?? []).map((d) => ({
        label: partLabel(d),
        result: String(parts[d]?.solution?.result ?? ''),
      })),
    }
    // The run must be this student's go at this exercise, and the part still open.
    const { data: runRows, error: runError } = await admin
      .from('attempts')
      .select('user_id, exercise_id, part_index')
      .eq('run_id', runId)
    if (runError) {
      console.error('run check failed', runError.message)
      return json(
        { error: 'Die Korrektur ist gerade nicht verfügbar. Versuch es gleich noch einmal.' },
        503,
      )
    }
    const rows = (runRows ?? []) as { user_id: string; exercise_id: string; part_index: number }[]
    if (rows.some((r) => r.user_id !== userId || r.exercise_id !== exercise.id)) {
      return json({ error: 'Diese Bearbeitung gehört zu einer anderen Aufgabe.' }, 409)
    }
    if (rows.some((r) => r.part_index === partIndex)) {
      return json({ error: 'Diese Teilaufgabe hast du schon abgegeben.' }, 409)
    }
  } else if (partIndex !== null) {
    return json({ error: 'invalid partIndex' }, 400)
  }
  if (!(GRADABLE_TYPES as readonly string[]).includes(gradedType)) {
    return json({ error: 'Diese Aufgabe wird nicht handschriftlich korrigiert.' }, 400)
  }

  // --- ask the model ----------------------------------------------------------------------------
  const skillOptions = await loadSkillOptions(admin, exercise, partIndex)
  const prompt = buildPrompt({
    type: gradedType,
    prompt: exercise.prompt,
    answer: solution.answer,
    solution: solution.solution,
    kind,
    skills: skillOptions,
    part: partContext,
  })
  let feedback
  try {
    feedback = await gradeWithModel({
      provider,
      apiKey,
      model,
      system: prompt.system,
      user: prompt.user,
      image: { mime, base64: image },
      anthropicSdk,
      anthropicFallbacks: Deno.env.get('ANTHROPIC_FALLBACKS') !== 'off',
      skills: skillOptions.map((k) => k.slug),
    })
  } catch (e) {
    const err = e instanceof ProviderError ? e : null
    // Only kind/status – never bodies (they could contain the image or the student's work).
    console.error('grading failed', err?.kind ?? 'unknown', err?.status ?? '')
    if (err?.kind === 'timeout') {
      return json(
        {
          error:
            'Die Korrektur hat zu lange gedauert. Gib deine Lösung noch einmal ab – deine Eingabe bleibt erhalten.',
        },
        504,
      )
    }
    if (err?.kind === 'rate_limited') {
      return json(
        {
          error: 'Die Korrektur ist gerade ausgelastet. Warte einen Moment und gib noch einmal ab.',
        },
        503,
      )
    }
    return json(
      {
        error:
          'Die Korrektur ist gerade nicht verfügbar. Versuch es in ein paar Minuten noch einmal.',
      },
      502,
    )
  }

  const outcome = evaluateFeedback(feedback, { type: gradedType, answer: solution.answer })

  // Unreadable: no attempt, no penalty; the hints already revealed stay as they are.
  if (outcome.status === 'unreadable') {
    await setOutcome('unreadable')
    return json({ status: 'unreadable', reason: outcome.reason })
  }

  // Exam: store the graded answer (1 / 0.5 for a correct result with a wrong step / 0) and reveal
  // nothing – correctness and solution come with finish_exam.
  if (examSessionId) {
    if ((await examOpen()) !== 'ok') {
      return json({ error: 'Die Prüfungszeit ist abgelaufen.' }, 409)
    }
    const points = outcome.correct ? 1 : outcome.final.verdict === 'correct' ? 0.5 : 0
    const { error } = await admin.from('exam_answers').upsert({
      session_id: examSessionId,
      exercise_id: exercise.id,
      user_id: userId,
      answer: { kind },
      correct: outcome.correct,
      points,
      feedback: {
        summary: outcome.summary,
        steps: outcome.steps,
        final: outcome.final,
        presentation: outcome.presentation,
        model,
      },
      answered_at: new Date().toISOString(),
    })
    if (error) {
      console.error('exam answer insert failed', error.message)
      return json(
        { error: 'Deine Abgabe konnte nicht gespeichert werden. Gib sie noch einmal ab.' },
        500,
      )
    }
    await setOutcome('graded')
    return json({ status: 'saved' })
  }

  const { id: attemptId, error: insertError } = await recordGradedAttempt(admin, {
    userId,
    exerciseId: exercise.id,
    subtopicId: exercise.subtopic_id,
    correct: outcome.correct,
    answer: { kind },
    feedback: {
      summary: outcome.summary,
      steps: outcome.steps,
      final: outcome.final,
      presentation: outcome.presentation,
      model,
    },
    part,
  })
  if (insertError?.code === '23505') {
    return json({ error: 'Diese Teilaufgabe hast du schon abgegeben.' }, 409)
  }
  if (insertError || !attemptId) {
    console.error('attempt insert failed', insertError?.message)
    return json(
      { error: 'Deine Abgabe konnte nicht gespeichert werden. Gib sie noch einmal ab.' },
      500,
    )
  }
  await setOutcome('graded')

  // Skill evidence (private.record_skill_evidence via RPC): named error skills of the wrong steps.
  // A failure must not cost the student the graded answer, so it is only logged (status text only).
  const { error: evidenceError } = await admin.rpc('record_graded_skill_evidence', {
    p_attempt_id: attemptId,
    p_error_skills: errorSkills(outcome.steps),
  })
  if (evidenceError) console.error('skill evidence failed', evidenceError.message)

  return json({
    status: 'graded',
    correct: outcome.correct,
    // skills stay invisible to students (plan decision 3): not part of the response
    steps: outcome.steps.map(({ skill: _skill, ...step }) => step),
    final: outcome.final,
    summary: outcome.summary,
    presentation: outcome.presentation,
    answer: solution.answer,
    solution: solution.solution,
  })
})
