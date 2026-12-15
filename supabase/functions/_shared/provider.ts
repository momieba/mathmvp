// Provider abstraction for the handwriting grading: `gradeWithModel` hides which AI service is used.
// Adapter selection via secret GRADING_PROVIDER (default `gemini-developer`, alternative
// `anthropic` = Claude API, target provider before go-live, see docs/TODO.md). An adapter only has
// to implement `ProviderAdapter`.
// The image is only forwarded in the request – it is never stored or logged here.
import {
  buildFeedbackSchema,
  normalizeModelFeedback,
  type ImageMime,
  type ModelFeedback,
} from './grading.ts'

export type ModelRequest = {
  system: string
  user: string
  image: { mime: ImageMime; base64: string }
  /** JSON Schema (provider neutral) the answer must follow. */
  schema: object
}

export type AdapterConfig = {
  apiKey: string
  model: string
  signal: AbortSignal
  fetchImpl: typeof fetch
  /** Claude SDK (injected by the Edge Function, mocked in tests). Only used by `anthropic`. */
  anthropicSdk?: AnthropicSdk
  /** Refusal fallbacks of the Claude API (default true, see `anthropic`). */
  anthropicFallbacks?: boolean
  /** Claude `output_config.effort` (default ANTHROPIC_EFFORT); ignored by other adapters. */
  effort?: string
}

/** Returns the raw (parsed JSON) model answer. Throws ProviderError. */
export type ProviderAdapter = (req: ModelRequest, cfg: AdapterConfig) => Promise<unknown>

export type ProviderErrorKind =
  'unavailable' | 'rate_limited' | 'invalid_response' | 'timeout' | 'refused'

export class ProviderError extends Error {
  kind: ProviderErrorKind
  status?: number
  constructor(kind: ProviderErrorKind, message: string, status?: number) {
    super(message)
    this.kind = kind
    this.status = status
  }
}

// --- Adapter: Gemini Developer API (MVP) --------------------------------------------------------

const toGeminiSchema = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(toGeminiSchema)
  if (typeof node !== 'object' || node === null) return node
  return Object.fromEntries(
    Object.entries(node).map(([k, v]) => [
      k,
      k === 'type' && typeof v === 'string' ? v.toUpperCase() : toGeminiSchema(v),
    ]),
  )
}

export const geminiDeveloper: ProviderAdapter = async (req, cfg) => {
  const res = await cfg.fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
      signal: cfg.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [
          {
            role: 'user',
            parts: [
              { text: req.user },
              { inline_data: { mime_type: req.image.mime, data: req.image.base64 } },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: toGeminiSchema(req.schema),
          temperature: 0.2,
        },
      }),
    },
  )
  if (res.status === 429) throw new ProviderError('rate_limited', 'provider rate limit', 429)
  if (!res.ok) {
    // Only the status goes to the log, never request or response bodies (may contain the image).
    throw new ProviderError('unavailable', `provider status ${res.status}`, res.status)
  }
  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[]
  }
  const text = body.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === 'string')?.text
  if (!text) throw new ProviderError('invalid_response', 'empty model response')
  try {
    return JSON.parse(text)
  } catch {
    throw new ProviderError('invalid_response', 'model response is not JSON')
  }
}

// --- Adapter: Claude API (Anthropic) -----------------------------------------------------------
// Uses the official SDK `@anthropic-ai/sdk`. It cannot be imported here (Deno `npm:` specifier,
// not resolvable by tsc/Vitest), so the Edge Function injects it (`AnthropicSdk`); the types below
// only describe the small part we use.

type ErrorClass = abstract new (...args: never[]) => Error

type AnthropicMessageLike = {
  stop_reason: string | null
  stop_details?: { category?: string | null } | null
  content: { type: string; text?: string }[]
}

type AnthropicCreate = (
  params: Record<string, unknown>,
  options?: { signal?: AbortSignal },
) => Promise<AnthropicMessageLike>

export type AnthropicClientLike = {
  messages: { create: AnthropicCreate }
  beta: { messages: { create: AnthropicCreate } }
}

export type AnthropicSdk = {
  createClient(options: { apiKey: string; maxRetries: number }): AnthropicClientLike
  errors: {
    APIError: ErrorClass
    APIUserAbortError: ErrorClass
    APIConnectionTimeoutError: ErrorClass
    RateLimitError: ErrorClass
  }
}

export const ANTHROPIC_MAX_TOKENS = 16_000 // thinking + JSON answer share this limit
export const ANTHROPIC_EFFORT = 'medium' // default of Opus 5.5; enough for step-wise grading, keeps latency in check
const ANTHROPIC_MAX_RETRIES = 1 // SDK retries (429/5xx); the whole call stays under the function timeout

/** Short note for the Claude system prompt (conditions for services used by minors). */
export const ANTHROPIC_SAFETY_NOTE = [
  'Hinweis zum Einsatz: Die Nutzerinnen und Nutzer sind Schülerinnen und Schüler, teils minderjährig.',
  'Deine Antwort enthält ausschließlich die Bewertung im vorgegebenen JSON-Schema – kein freier Chat, keine Rückfragen, keine Ratschläge außerhalb der Mathe-Bewertung.',
  'Gib keine personenbezogenen Daten wieder (Namen, Gesichter, Adressen, Kontaktdaten o. Ä.), auch wenn sie auf dem Bild zu sehen sind.',
].join('\n')

/** Structured outputs need `additionalProperties: false` on every object; descriptions stay. */
export const toAnthropicSchema = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(toAnthropicSchema)
  if (typeof node !== 'object' || node === null) return node
  const copy: Record<string, unknown> = Object.fromEntries(
    Object.entries(node).map(([k, v]) => [k, toAnthropicSchema(v)]),
  )
  if (copy.type === 'object') copy.additionalProperties = false
  return copy
}

export const anthropic: ProviderAdapter = async (req, cfg) => {
  const sdk = cfg.anthropicSdk
  if (!sdk) throw new ProviderError('unavailable', 'anthropic sdk missing')
  const client = sdk.createClient({ apiKey: cfg.apiKey, maxRetries: ANTHROPIC_MAX_RETRIES })

  // No `thinking` (always adaptive on Opus 5.5; `disabled`/`budget_tokens` would be a 400), no
  // prefill, no sampling parameters.
  const params: Record<string, unknown> = {
    model: cfg.model,
    max_tokens: ANTHROPIC_MAX_TOKENS,
    system: `${req.system}\n\n${ANTHROPIC_SAFETY_NOTE}`,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: req.image.mime, data: req.image.base64 },
          },
          { type: 'text', text: req.user },
        ],
      },
    ],
    output_config: {
      effort: cfg.effort ?? ANTHROPIC_EFFORT,
      format: { type: 'json_schema', schema: toAnthropicSchema(req.schema) },
    },
  }
  const useFallbacks = cfg.anthropicFallbacks !== false
  if (useFallbacks) {
    // A safety classifier may decline; the API then re-runs the request on its default fallback.
    params.betas = ['server-side-fallback-2026-07-01']
    params.fallbacks = 'default'
  }

  let message: AnthropicMessageLike
  try {
    const target = useFallbacks ? client.beta.messages : client.messages
    message = await target.create(params, { signal: cfg.signal })
  } catch (e) {
    const { errors } = sdk
    // Only the status goes to the log, never SDK messages (they can contain request/response parts).
    if (e instanceof errors.APIUserAbortError || e instanceof errors.APIConnectionTimeoutError) {
      throw new ProviderError('timeout', 'model timeout')
    }
    const status = (e as { status?: number }).status
    if (e instanceof errors.RateLimitError || status === 429 || status === 529) {
      throw new ProviderError('rate_limited', 'provider rate limit', status ?? 429)
    }
    if (e instanceof errors.APIError) {
      throw new ProviderError('unavailable', `provider status ${status ?? 'none'}`, status)
    }
    throw e
  }

  if (message.stop_reason === 'refusal') {
    throw new ProviderError(
      'refused',
      `model refusal (${message.stop_details?.category ?? 'unknown'})`,
    )
  }
  if (message.stop_reason === 'max_tokens') {
    throw new ProviderError('invalid_response', 'model response truncated (max_tokens)')
  }
  const text = message.content
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
  if (!text) throw new ProviderError('invalid_response', 'empty model response')
  try {
    return JSON.parse(text)
  } catch {
    throw new ProviderError('invalid_response', 'model response is not JSON')
  }
}

export const ADAPTERS: Record<string, ProviderAdapter> = {
  'gemini-developer': geminiDeveloper,
  anthropic,
}

// --- callModel / gradeWithModel ----------------------------------------------------------------

export type CallModelInput<T> = {
  provider: string
  apiKey: string
  model: string
  system: string
  user: string
  image: { mime: ImageMime; base64: string }
  /** JSON Schema (provider neutral) of the answer. */
  schema: object
  /** Validates/cleans the parsed answer; null = does not follow the schema. */
  normalize: (raw: unknown) => T | null
  timeoutMs?: number
  retryDelayMs?: number
  fetchImpl?: typeof fetch
  anthropicSdk?: AnthropicSdk
  anthropicFallbacks?: boolean
  /** Claude effort (default ANTHROPIC_EFFORT). */
  effort?: string
}

/**
 * Asks the model for a structured answer. One retry on 429/503 (provider overloaded), overall
 * timeout via AbortController. Throws ProviderError.
 */
export async function callModel<T>(input: CallModelInput<T>): Promise<T> {
  const adapter = ADAPTERS[input.provider]
  if (!adapter) throw new ProviderError('unavailable', `unknown provider ${input.provider}`)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 45_000)
  const request: ModelRequest = {
    system: input.system,
    user: input.user,
    image: input.image,
    schema: input.schema,
  }
  const cfg: AdapterConfig = {
    apiKey: input.apiKey,
    model: input.model,
    signal: controller.signal,
    fetchImpl: input.fetchImpl ?? fetch,
    anthropicSdk: input.anthropicSdk,
    anthropicFallbacks: input.anthropicFallbacks,
    effort: input.effort,
  }

  try {
    let raw: unknown
    try {
      raw = await adapter(request, cfg)
    } catch (e) {
      const retryable =
        e instanceof ProviderError && (e.kind === 'rate_limited' || e.status === 503)
      if (!retryable) throw e
      await new Promise((r) => setTimeout(r, input.retryDelayMs ?? 1500))
      raw = await adapter(request, cfg)
    }
    const result = input.normalize(raw)
    if (result === null)
      throw new ProviderError('invalid_response', 'response does not match schema')
    return result
  } catch (e) {
    if (e instanceof ProviderError) throw e
    if (controller.signal.aborted) throw new ProviderError('timeout', 'model timeout')
    throw new ProviderError('unavailable', 'request failed')
  } finally {
    clearTimeout(timer)
  }
}

export type GradeWithModelInput = Omit<CallModelInput<ModelFeedback>, 'schema' | 'normalize'> & {
  /** Skill slugs the model may name for wrong steps (`steps[].skill`); default none. */
  skills?: readonly string[]
}

/** Structured step-by-step feedback for the handwriting grading (see callModel). */
export function gradeWithModel(input: GradeWithModelInput): Promise<ModelFeedback> {
  const skills = input.skills ?? []
  return callModel({
    ...input,
    schema: buildFeedbackSchema(skills),
    normalize: (raw) => normalizeModelFeedback(raw, skills),
  })
}
