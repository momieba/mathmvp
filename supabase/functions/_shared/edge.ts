// Helpers shared by the Edge Functions (no `npm:` imports: this folder is also checked by tsc and
// tested with Vitest). The Supabase client is passed in and only typed structurally.
import { exceededLimit, type Limits } from './grading.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

type DbError = { message: string } | null

/** The part of a supabase-js query builder `takeQuota` uses. */
export type QuotaFilter = PromiseLike<{ count?: number | null; error: DbError }> & {
  eq(column: string, value: string): QuotaFilter
  lt(column: string, value: string): QuotaFilter
  gte(column: string, value: string): QuotaFilter
}
export type QuotaClient = {
  from(table: 'grading_requests'): {
    delete(): QuotaFilter
    insert(row: { user_id: string; kind: QuotaKind }): {
      select(columns: 'id'): {
        single(): PromiseLike<{ data: { id: string } | null; error: DbError }>
      }
    }
    select(columns: 'id', options: { count: 'exact'; head: true }): QuotaFilter
  }
}

export type QuotaKind = 'grade' | 'hint'

export type QuotaResult =
  | { ok: true; requestId: string }
  | { ok: false; reason: 'minute' | 'day' | 'global' | 'unavailable' }

/**
 * Books one model request in `grading_requests` and checks the limits. Every request counts (also
 * unreadable ones and failures); a rejected request is deleted again and does not count. Per-user
 * limits count only requests of the same `kind` (help must not use up the grading quota and vice
 * versa), the global daily limit counts all kinds (cost cap). If counting fails the request is
 * refused: the limit must never be silently off.
 */
export async function takeQuota(
  db: QuotaClient,
  userId: string,
  kind: QuotaKind,
  limits: Limits,
  now = Date.now(),
): Promise<QuotaResult> {
  const table = () => db.from('grading_requests')
  const since = (ms: number) => new Date(now - ms).toISOString()

  await table()
    .delete()
    .eq('user_id', userId)
    .lt('created_at', since(2 * DAY))
  const { data: row, error: insertError } = await table()
    .insert({ user_id: userId, kind })
    .select('id')
    .single()
  if (insertError || !row) {
    console.error('grading_requests insert failed', insertError?.message)
    return { ok: false, reason: 'unavailable' }
  }

  const countSince = async (ms: number, ownOnly: boolean) => {
    let q = table().select('id', { count: 'exact', head: true }).gte('created_at', since(ms))
    if (ownOnly) q = q.eq('user_id', userId).eq('kind', kind)
    const { count, error } = await q
    if (error) console.error('grading_requests count failed', error.message)
    return error ? null : (count ?? 0)
  }
  const [minute, day, globalDay] = await Promise.all([
    countSince(MINUTE, true),
    countSince(DAY, true),
    countSince(DAY, false),
  ])
  const exceeded =
    minute === null || day === null || globalDay === null
      ? 'unavailable'
      : exceededLimit({ minute, day, globalDay }, limits)
  if (exceeded) {
    await table().delete().eq('id', row.id)
    return { ok: false, reason: exceeded }
  }
  return { ok: true, requestId: row.id }
}

/** Seconds for the Retry-After header of a refused request. */
export const retryAfter = (reason: 'minute' | 'day' | 'global' | 'unavailable') =>
  reason === 'minute' ? '60' : reason === 'unavailable' ? '10' : '3600'
