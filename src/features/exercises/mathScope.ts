import { all, create } from 'mathjs'

/**
 * Restricted mathjs evaluator for content expressions (template parameters, `followUp` of
 * sub-tasks): expressions may compute, but not redefine the parser or units. `extra` functions
 * (e.g. the LaTeX helpers of the generator) are added before the parser is locked.
 * Node scripts and generator only – keep mathjs out of the app bundle.
 */
export function createRestrictedMath(extra: Record<string, (...args: never[]) => unknown> = {}): {
  evaluate: (expr: string, scope?: Record<string, unknown>) => unknown
} {
  const math = create(all!, { number: 'number', matrix: 'Array' })
  if (Object.keys(extra).length) math.import(extra, { override: true })
  // Bind before locking: the lock below replaces `evaluate` inside expressions *and* on the instance.
  const evaluate = math.evaluate.bind(math) as (
    expr: string,
    scope?: Record<string, unknown>,
  ) => unknown
  const blocked = () => {
    throw new Error('function disabled in templates')
  }
  math.import(
    {
      import: blocked,
      createUnit: blocked,
      evaluate: blocked,
      parse: blocked,
      simplify: blocked,
      derivative: blocked,
      resolve: blocked,
      reviver: blocked,
    },
    { override: true },
  )
  return { evaluate }
}
