import { describe, expect, it, vi } from 'vitest'
import { takeQuota, type QuotaClient } from './edge'

type Call = { op: string; filters: [string, string, string][]; row?: unknown }

/** Fake grading_requests table: counts are returned per filter set by `counts`. */
function fakeDb(opts: {
  counts?: (filters: [string, string, string][]) => number | null
  insertFails?: boolean
}) {
  const calls: Call[] = []
  const filter = (
    call: Call,
    result: () => { count?: number | null; error: { message: string } | null },
  ) => {
    const f = {
      eq: (c: string, v: string) => (call.filters.push(['eq', c, v]), f),
      lt: (c: string, v: string) => (call.filters.push(['lt', c, v]), f),
      gte: (c: string, v: string) => (call.filters.push(['gte', c, v]), f),
      then: (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res),
    }
    return f
  }
  const db = {
    from: () => ({
      delete: () => {
        const call: Call = { op: 'delete', filters: [] }
        calls.push(call)
        return filter(call, () => ({ error: null }))
      },
      insert: (row: unknown) => {
        calls.push({ op: 'insert', filters: [], row })
        return {
          select: () => ({
            single: () =>
              Promise.resolve(
                opts.insertFails
                  ? { data: null, error: { message: 'x' } }
                  : { data: { id: 'req-1' }, error: null },
              ),
          }),
        }
      },
      select: () => {
        const call: Call = { op: 'count', filters: [] }
        calls.push(call)
        return filter(call, () => {
          const count = opts.counts ? opts.counts(call.filters) : 1
          return count === null ? { error: { message: 'down' } } : { count, error: null }
        })
      },
    }),
  }
  return { db: db as unknown as QuotaClient, calls }
}

const limits = { perMinute: 2, perDay: 5, globalPerDay: 10 }
const own = (f: [string, string, string][]) => f.some(([op, c]) => op === 'eq' && c === 'user_id')

describe('takeQuota', () => {
  it('books the request with its kind and counts own requests of that kind only', async () => {
    const { db, calls } = fakeDb({})
    const res = await takeQuota(db, 'u1', 'hint', limits, Date.parse('2026-12-15T12:00:00Z'))
    expect(res).toEqual({ ok: true, requestId: 'req-1' })
    expect(calls.find((c) => c.op === 'insert')?.row).toEqual({ user_id: 'u1', kind: 'hint' })
    const counts = calls.filter((c) => c.op === 'count')
    expect(counts).toHaveLength(3)
    for (const c of counts.filter((x) => own(x.filters))) {
      expect(c.filters).toContainEqual(['eq', 'kind', 'hint'])
    }
    // global count: all users, all kinds
    expect(counts.filter((c) => !own(c.filters))[0].filters).toHaveLength(1)
    // old rows of the user are cleaned up first
    expect(calls[0]).toMatchObject({ op: 'delete' })
    expect(calls[0].filters).toContainEqual(['lt', 'created_at', '2026-12-13T12:00:00.000Z'])
  })

  it('rejects and deletes the booking when a limit is exceeded', async () => {
    const { db, calls } = fakeDb({ counts: (f) => (own(f) ? 3 : 3) })
    expect(await takeQuota(db, 'u1', 'grade', limits)).toEqual({ ok: false, reason: 'minute' })
    expect(calls.at(-1)).toMatchObject({ op: 'delete', filters: [['eq', 'id', 'req-1']] })
  })

  it('reports the global limit', async () => {
    const { db } = fakeDb({ counts: (f) => (own(f) ? 1 : 11) })
    expect(await takeQuota(db, 'u1', 'grade', limits)).toEqual({ ok: false, reason: 'global' })
  })

  it('refuses when counting or booking fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await takeQuota(fakeDb({ counts: () => null }).db, 'u1', 'grade', limits)).toEqual({
      ok: false,
      reason: 'unavailable',
    })
    expect(await takeQuota(fakeDb({ insertFails: true }).db, 'u1', 'grade', limits)).toEqual({
      ok: false,
      reason: 'unavailable',
    })
    spy.mockRestore()
  })
})
