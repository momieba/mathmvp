// "Wo hänge ich?": looks at the student's unfinished working (drawing or photo) and returns a short
// hint for the next step of the model solution – never the result (spec
// docs/specs/2026-12-15-wo-haenge-ich.md). The image is only forwarded to the model and never
// stored or logged; the hint text is not stored either (hint_usage records kind/step/time only).
//
// Secrets (Supabase → Edge Functions → Secrets), shared with grade-handwriting:
//   GRADING_PROVIDER, GEMINI_API_KEY / ANTHROPIC_API_KEY, GEMINI_MODEL / ANTHROPIC_MODEL,
//   ANTHROPIC_FALLBACKS, GRADING_LIMIT_GLOBAL_PER_DAY (global cap counts grading AND hints)
// Own (all optional):
//   HINT_MODEL                         model id, default = the grading model of the provider
//   HINT_EFFORT                        Claude effort, default `low`
//   HINT_LIMIT_PER_MINUTE / _PER_DAY   defaults 6 / 60, 0 = off
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the runtime.
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { retryAfter, takeQuota, type QuotaClient } from '../_shared/edge.ts'
import {
  GRADABLE_TYPES,
  detectImageMime,
  parseHintLimits,
  stripDataUrl,
} from '../_shared/grading.ts'
import {
  HINT_SCHEMA,
  MAX_PREVIOUS_HINTS,
  buildHintPrompt,
  normalizeHintFeedback,
  toHintResponse,
  type HintStep,
} from '../_shared/hint.ts'
import { ProviderError, callModel, type AnthropicSdk } from '../_shared/provider.ts'

// Same table as in grade-handwriting (kept in sync by hand: index files are not shared).
const DEFAULT_MODELS: Record<string, { keyEnv: string; modelEnv: string; model: string }> = {
  'gemini-developer': {
    keyEnv: 'GEMINI_API_KEY',
    modelEnv: 'GEMINI_MODEL',
    model: 'gemini-3.1-flash-lite',
  },
  anthropic: { keyEnv: 'ANTHROPIC_API_KEY', modelEnv: 'ANTHROPIC_MODEL', model: 'claude-opus-5-5' },
}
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
const MAX_IMAGE_BASE64 = 2_000_000
const MAX_BODY_BYTES = 2_100_000
const TIMEOUT_MS = 25_000
const EXAM_GRACE_MS = 60_000 // keep in sync with private.exam_grace()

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

const UNAVAILABLE = 'Die Hilfe ist gerade nicht verfügbar. Nimm so lange die normalen Hinweise.'
const limitMessages = {
  minute:
    'Du hast gerade oft nach Hilfe gefragt. Warte eine Minute – die normalen Hinweise gehen sofort.',
  day: 'Für heute ist die Hilfe zu deiner Rechnung aufgebraucht. Die normalen Hinweise gehen weiter.',
  global: 'Die Hilfe ist heute sehr gefragt. Nimm so lange die normalen Hinweise.',
} as const

type Part = { type?: string; answer?: unknown; solution?: { steps?: unknown; result?: unknown } }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return json({ error: 'Das Bild ist zu groß.' }, 413)
  }

  const provider = Deno.env.get('GRADING_PROVIDER') ?? 'gemini-developer'
  const providerConfig = DEFAULT_MODELS[provider]
  const apiKey = providerConfig ? Deno.env.get(providerConfig.keyEnv) : undefined
  if (!providerConfig || !apiKey) return json({ error: UNAVAILABLE }, 500)
  const model =
    Deno.env.get('HINT_MODEL') ?? Deno.env.get(providerConfig.modelEnv) ?? providerConfig.model
  const effort = Deno.env.get('HINT_EFFORT') ?? 'low'

  // --- who is calling? ---------------------------------------------------------------------------
  const userClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
  )
  const { data: userData, error: userError } = await userClient.auth.getUser()
  if (userError || !userData.user) return json({ error: 'Bitte melde dich neu an.' }, 401)
  const userId = userData.user.id

  // --- input -------------------------------------------------------------------------------------
  let body: {
    exerciseId?: unknown
    image?: unknown
    kind?: unknown
    partIndex?: unknown
    previousHints?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }
  if (typeof body.exerciseId !== 'string' || typeof body.image !== 'string') {
    return json({ error: 'exerciseId and image are required' }, 400)
  }
  const exerciseId = body.exerciseId
  const image = stripDataUrl(body.image)
  if (image === '') return json({ error: 'exerciseId and image are required' }, 400)
  if (image.length > MAX_IMAGE_BASE64) return json({ error: 'Das Bild ist zu groß.' }, 413)
  const mime = detectImageMime(image)
  if (!mime) return json({ error: 'Dieses Bildformat wird nicht unterstützt.' }, 400)
  const kind = body.kind === 'photo' ? 'photo' : 'drawing'
  const partIndex =
    body.partIndex === undefined || body.partIndex === null
      ? null
      : Number.isInteger(body.partIndex) && (body.partIndex as number) >= 0
        ? (body.partIndex as number)
        : undefined
  if (partIndex === undefined) return json({ error: 'invalid partIndex' }, 400)
  const previousHints = (Array.isArray(body.previousHints) ? body.previousHints : [])
    .filter((h): h is string => typeof h === 'string')
    .slice(-MAX_PREVIOUS_HINTS)

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  // --- no help during an open exam containing this exercise (like private.in_open_exam) ----------
  const { data: openExams, error: examError } = await admin
    .from('exam_sessions')
    .select('deadline_at')
    .eq('user_id', userId)
    .is('submitted_at', null)
    .contains('exercise_ids', [exerciseId])
  if (examError) {
    console.error('exam check failed', examError.message)
    return json({ error: UNAVAILABLE }, 503)
  }
  if (
    (openExams ?? []).some(
      (s: { deadline_at: string }) =>
        Date.now() <= new Date(s.deadline_at).getTime() + EXAM_GRACE_MS,
    )
  ) {
    return json({ error: 'In der Prüfung gibt es keine Hilfe.' }, 409)
  }

  // --- exercise + reference solution (service role: solutions are not readable by students) -------
  const { data: exercise } = await admin
    .from('exercises')
    .select('id, type, prompt, presentation')
    .eq('id', exerciseId)
    .eq('status', 'published')
    .maybeSingle()
  if (!exercise) return json({ error: 'Diese Aufgabe gibt es nicht.' }, 404)
  const { data: solutionRow } = await admin
    .from('exercise_solutions')
    .select('answer, solution, parts')
    .eq('exercise_id', exercise.id)
    .single()
  if (!solutionRow) return json({ error: UNAVAILABLE }, 500)

  let type: string
  let answer: unknown
  let solution: Part['solution']
  let part: { label: string; prompt: string } | undefined
  if (exercise.type === 'multipart') {
    const parts = (Array.isArray(solutionRow.parts) ? solutionRow.parts : []) as Part[]
    const shown = (exercise.presentation as { parts?: { prompt?: string }[] } | null)?.parts ?? []
    if (partIndex === null || partIndex >= parts.length) {
      return json({ error: 'invalid partIndex' }, 400)
    }
    type = String(parts[partIndex].type)
    answer = parts[partIndex].answer
    solution = parts[partIndex].solution
    part = { label: String.fromCharCode(97 + partIndex), prompt: shown[partIndex]?.prompt ?? '' }
  } else {
    if (partIndex !== null) return json({ error: 'invalid partIndex' }, 400)
    type = exercise.type
    answer = solutionRow.answer
    solution = solutionRow.solution as Part['solution']
  }
  if (!(GRADABLE_TYPES as readonly string[]).includes(type)) {
    return json({ error: 'Zu dieser Aufgabe gibt es keine Hilfe zur Rechnung.' }, 400)
  }
  const steps = (Array.isArray(solution?.steps) ? solution.steps : []) as HintStep[]
  const result = typeof solution?.result === 'string' ? solution.result : ''

  // --- rate limit (own quota per user, global cap shared with grading) ---------------------------
  const quota = await takeQuota(
    admin as unknown as QuotaClient,
    userId,
    'hint',
    parseHintLimits((name) => Deno.env.get(name)),
  )
  if (!quota.ok) {
    if (quota.reason === 'unavailable') return json({ error: UNAVAILABLE }, 503)
    return json({ error: limitMessages[quota.reason] }, 429, {
      'Retry-After': retryAfter(quota.reason),
    })
  }
  const setOutcome = (outcome: 'hinted' | 'unreadable') =>
    admin.from('grading_requests').update({ outcome }).eq('id', quota.requestId)

  // --- ask the model -----------------------------------------------------------------------------
  const prompt = buildHintPrompt({
    type,
    prompt: exercise.prompt,
    part,
    answer,
    steps,
    result,
    kind,
    previousHints,
  })
  let feedback
  try {
    feedback = await callModel({
      provider,
      apiKey,
      model,
      system: prompt.system,
      user: prompt.user,
      image: { mime, base64: image },
      schema: HINT_SCHEMA,
      normalize: normalizeHintFeedback,
      effort,
      timeoutMs: TIMEOUT_MS,
      anthropicSdk,
      anthropicFallbacks: Deno.env.get('ANTHROPIC_FALLBACKS') !== 'off',
    })
  } catch (e) {
    const err = e instanceof ProviderError ? e : null
    // Only kind/status – never bodies (they could contain the image or the student's work).
    console.error('hint failed', err?.kind ?? 'unknown', err?.status ?? '')
    if (err?.kind === 'timeout') return json({ error: UNAVAILABLE }, 504)
    return json({ error: UNAVAILABLE }, err?.kind === 'rate_limited' ? 503 : 502)
  }

  const response = toHintResponse(feedback, { type, prompt: exercise.prompt, answer, steps })
  if (response.status === 'unreadable') {
    await setOutcome('unreadable')
    return json(response)
  }
  await setOutcome('hinted')

  // Only a delivered hint counts as help (help_credit): kind/target step/time, never the text.
  if (response.status === 'hint') {
    const { error } = await admin.from('hint_usage').insert({
      user_id: userId,
      exercise_id: exercise.id,
      hint_index: response.revealIndex,
      part_index: partIndex,
      kind: 'ai_hint',
    })
    if (error) {
      // Without the log the help would be free: do not hand out the hint.
      console.error('hint_usage insert failed', error.message)
      return json({ error: UNAVAILABLE }, 503)
    }
  }
  return json(response)
})
