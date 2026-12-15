import {
  ANTHROPIC_SAFETY_NOTE,
  callModel,
  gradeWithModel,
  toAnthropicSchema,
  type AnthropicSdk,
} from './provider.ts'

const valid = {
  readable: true,
  steps: [{ studentWork: '$x=1$', verdict: 'correct', comment: 'Ok', referenceStep: 1 }],
  final: { studentValue: '1', verdict: 'correct', comment: 'Ok' },
  summary: 'Gut',
}

const base = {
  provider: 'anthropic',
  apiKey: 'test-key',
  model: 'claude-opus-5-5',
  system: 'sys',
  user: 'usr',
  image: { mime: 'image/png' as const, base64: 'AAAA' },
  retryDelayMs: 0,
}

class FakeAPIError extends Error {
  status?: number
  constructor(status?: number) {
    super('fake sdk message with secrets')
    this.status = status
  }
}
class FakeRateLimitError extends FakeAPIError {}
class FakeAbortError extends FakeAPIError {}
class FakeTimeoutError extends FakeAPIError {}

const errors = {
  APIError: FakeAPIError,
  APIUserAbortError: FakeAbortError,
  APIConnectionTimeoutError: FakeTimeoutError,
  RateLimitError: FakeRateLimitError,
}

const message = (over: Record<string, unknown> = {}) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'thinking' }, { type: 'text', text: JSON.stringify(valid) }],
  ...over,
})

type Params = {
  model: string
  max_tokens: number
  system: string
  messages: { role: string; content: Record<string, unknown>[] }[]
  output_config: {
    effort: string
    format: { type: string; schema: Record<string, unknown> & { properties: any } }
  }
  betas?: string[]
  fallbacks?: string
}

function fakeSdk(result: () => Promise<unknown>) {
  const create = vi.fn(result)
  const createClient = vi.fn(() => ({ messages: { create }, beta: { messages: { create } } }))
  return { sdk: { createClient, errors } as unknown as AnthropicSdk, create, createClient }
}

describe('gradeWithModel (anthropic)', () => {
  it('callModel passes effort and uses the given schema and normalizer', async () => {
    const { sdk, create } = fakeSdk(async () =>
      message({ content: [{ type: 'text', text: '{"hint":"x"}' }] }),
    )
    const schema = { type: 'object', properties: { hint: { type: 'string' } }, required: ['hint'] }
    const out = await callModel({
      ...base,
      anthropicSdk: sdk,
      schema,
      effort: 'low',
      normalize: (raw) => (raw as { hint: string }).hint,
    })
    expect(out).toBe('x')
    const [params] = create.mock.calls[0] as unknown as [Params]
    expect(params.output_config.effort).toBe('low')
    expect(params.output_config.format.schema.properties).toHaveProperty('hint')
  })

  it('callModel rejects answers the normalizer refuses', async () => {
    const { sdk } = fakeSdk(async () =>
      message({ content: [{ type: 'text', text: '{"hint":"x"}' }] }),
    )
    await expect(
      callModel({ ...base, anthropicSdk: sdk, schema: {}, normalize: () => null }),
    ).rejects.toMatchObject({ kind: 'invalid_response' })
  })

  it('builds the request: model, image block, system note, structured output, fallbacks', async () => {
    const { sdk, create, createClient } = fakeSdk(async () => message())
    const result = await gradeWithModel({ ...base, anthropicSdk: sdk })
    expect(result.steps).toHaveLength(1)
    expect(createClient).toHaveBeenCalledWith({ apiKey: 'test-key', maxRetries: 1 })

    const [params, options] = create.mock.calls[0] as unknown as [Params, { signal: AbortSignal }]
    expect(params.model).toBe('claude-opus-5-5')
    expect(params.max_tokens).toBe(16000)
    expect(params.system.startsWith('sys')).toBe(true)
    expect(params.system).toContain(ANTHROPIC_SAFETY_NOTE)
    expect(params.messages).toHaveLength(1)
    expect(params.messages[0]?.role).toBe('user')
    expect(params.messages[0]?.content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'AAAA' },
    })
    expect(params.messages[0]?.content[1]).toEqual({ type: 'text', text: 'usr' })
    expect(params.output_config.effort).toBe('medium')
    expect(params.output_config.format.type).toBe('json_schema')
    expect(params.output_config.format.schema.additionalProperties).toBe(false)
    expect(params.output_config.format.schema.properties.steps.items.additionalProperties).toBe(
      false,
    )
    // Opus 5.5: no thinking config, no sampling parameters, no assistant prefill
    expect(params).not.toHaveProperty('thinking')
    expect(params).not.toHaveProperty('temperature')
    expect(params.messages.some((m) => m.role === 'assistant')).toBe(false)
    expect(params.betas).toEqual(['server-side-fallback-2026-07-01'])
    expect(params.fallbacks).toBe('default')
    expect(options.signal).toBeInstanceOf(AbortSignal)
  })

  it('uses the plain endpoint without fallbacks when switched off', async () => {
    const plain = vi.fn(async () => message())
    const beta = vi.fn(async () => message())
    const sdk = {
      createClient: () => ({ messages: { create: plain }, beta: { messages: { create: beta } } }),
      errors,
    } as unknown as AnthropicSdk
    await gradeWithModel({ ...base, anthropicSdk: sdk, anthropicFallbacks: false })
    expect(beta).not.toHaveBeenCalled()
    const [params] = plain.mock.calls[0] as unknown as [Params]
    expect(params).not.toHaveProperty('fallbacks')
    expect(params).not.toHaveProperty('betas')
  })

  it('passes the detected media type through', async () => {
    const { sdk, create } = fakeSdk(async () => message())
    await gradeWithModel({
      ...base,
      anthropicSdk: sdk,
      image: { mime: 'image/webp', base64: 'BBBB' },
    })
    const [params] = create.mock.calls[0] as unknown as [Params]
    expect(params.messages[0]?.content[0]).toMatchObject({
      source: { media_type: 'image/webp', data: 'BBBB' },
    })
  })

  it('treats a refusal as a grading error without feedback', async () => {
    const { sdk } = fakeSdk(async () =>
      message({ stop_reason: 'refusal', stop_details: { category: 'general_harms' }, content: [] }),
    )
    await expect(gradeWithModel({ ...base, anthropicSdk: sdk })).rejects.toMatchObject({
      kind: 'refused',
    })
  })

  it('treats max_tokens as a grading error', async () => {
    const { sdk } = fakeSdk(async () => message({ stop_reason: 'max_tokens' }))
    await expect(gradeWithModel({ ...base, anthropicSdk: sdk })).rejects.toMatchObject({
      kind: 'invalid_response',
    })
  })

  it('rejects empty, non-JSON and off-schema answers', async () => {
    for (const content of [
      [{ type: 'thinking' }],
      [{ type: 'text', text: 'hello' }],
      [{ type: 'text', text: '{"nope":true}' }],
    ]) {
      const { sdk } = fakeSdk(async () => message({ content }))
      await expect(gradeWithModel({ ...base, anthropicSdk: sdk })).rejects.toMatchObject({
        kind: 'invalid_response',
      })
    }
  })

  it('maps rate limit (one shared retry), overload and other API errors', async () => {
    const rl = fakeSdk(async () => {
      throw new FakeRateLimitError(429)
    })
    await expect(gradeWithModel({ ...base, anthropicSdk: rl.sdk })).rejects.toMatchObject({
      kind: 'rate_limited',
    })
    expect(rl.create).toHaveBeenCalledTimes(2)

    const overloaded = fakeSdk(async () => {
      throw new FakeAPIError(529)
    })
    await expect(gradeWithModel({ ...base, anthropicSdk: overloaded.sdk })).rejects.toMatchObject({
      kind: 'rate_limited',
    })

    const auth = fakeSdk(async () => {
      throw new FakeAPIError(401)
    })
    const err = await gradeWithModel({ ...base, anthropicSdk: auth.sdk }).catch((e) => e)
    expect(err).toMatchObject({ kind: 'unavailable', status: 401 })
    expect(String(err.message)).not.toContain('secrets') // SDK message is not passed on
    expect(auth.create).toHaveBeenCalledTimes(1)
  })

  it('maps SDK timeout and abort errors to timeout', async () => {
    for (const E of [FakeTimeoutError, FakeAbortError]) {
      const { sdk } = fakeSdk(async () => {
        throw new E()
      })
      await expect(gradeWithModel({ ...base, anthropicSdk: sdk })).rejects.toMatchObject({
        kind: 'timeout',
      })
    }
  })

  it('times out via the abort signal handed to the SDK', async () => {
    const sdk = {
      createClient: () => ({
        messages: { create: vi.fn() },
        beta: {
          messages: {
            create: (_p: unknown, o: { signal: AbortSignal }) =>
              new Promise((_res, rej) =>
                o.signal.addEventListener('abort', () => rej(new FakeAbortError())),
              ),
          },
        },
      }),
      errors,
    } as unknown as AnthropicSdk
    await expect(
      gradeWithModel({ ...base, anthropicSdk: sdk, timeoutMs: 20 }),
    ).rejects.toMatchObject({ kind: 'timeout' })
  })

  it('fails cleanly without an injected SDK, and gemini stays the default adapter name', async () => {
    await expect(gradeWithModel(base)).rejects.toMatchObject({ kind: 'unavailable' })
    await expect(gradeWithModel({ ...base, provider: 'nope' })).rejects.toMatchObject({
      kind: 'unavailable',
    })
  })
})

describe('gradeWithModel (anthropic) – skills', () => {
  it('sends the skill enum in the structured output schema and normalises the answer', async () => {
    const answer = {
      ...valid,
      steps: [{ ...valid.steps[0], verdict: 'incorrect', skill: 'vorzeichenregeln' }],
    }
    const { sdk, create } = fakeSdk(async () =>
      message({ content: [{ type: 'text', text: JSON.stringify(answer) }] }),
    )
    const result = await gradeWithModel({
      ...base,
      anthropicSdk: sdk,
      skills: ['vorzeichenregeln', 'pythagoras'],
    })
    expect(result.steps[0]?.skill).toBe('vorzeichenregeln')

    const [params] = create.mock.calls[0] as unknown as [Params]
    const items = params.output_config.format.schema.properties.steps.items
    expect(items.properties.skill).toEqual({
      type: 'string',
      enum: ['vorzeichenregeln', 'pythagoras', 'none'],
      description: expect.any(String),
    })
    expect(items.required).toContain('skill')
    expect(items.additionalProperties).toBe(false)
  })
})

describe('toAnthropicSchema', () => {
  it('sets additionalProperties:false on all objects without touching the input', () => {
    const input = { type: 'object', properties: { a: { type: 'object', properties: {} } } }
    const out = toAnthropicSchema(input) as { additionalProperties: boolean; properties: any }
    expect(out.additionalProperties).toBe(false)
    expect(out.properties.a.additionalProperties).toBe(false)
    expect(input).not.toHaveProperty('additionalProperties')
  })
})
