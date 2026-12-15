/**
 * Validation report for the student model (docs/specs/2026-11-25-skill-modell-und-wiederholung.md,
 * stage 6). Basis for deciding whether ADAPTIVE_SELECTION_ENABLED / SKILL_INSIGHTS_ENABLED may be
 * switched on. Only aggregates – no user ids in the output (mostly minor users).
 *
 *   npm run skills:report
 *
 * Requires VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local (never commit the key).
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import {
  computeSkillModel,
  replay,
  skillKey,
  type SkillEvent,
  type SkillLevel,
} from '../src/features/skills/model'
import type { Database } from '../src/types/database'

function loadEnv(file: string): Record<string, string> {
  try {
    return Object.fromEntries(
      readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .filter((l) => /^[A-Z0-9_]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
    )
  } catch {
    return {}
  }
}
const env = { ...loadEnv('.env.local'), ...process.env }
if (!env.VITE_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}
const db = createClient<Database>(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const PAGE = 1000
/** Reads all rows of a query page by page. */
async function all<T>(
  label: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw new Error(`${label}: ${JSON.stringify(error).slice(0, 300)}`)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

const [events, skills, prereqs, tags] = await Promise.all([
  all('skill_events', (a, b) =>
    db
      .from('skill_events')
      .select(
        'id, user_id, skill_id, subtopic_id, exercise_id, outcome, weight, difficulty, created_at',
      )
      .order('id')
      .range(a, b),
  ),
  all('skills', (a, b) => db.from('skills').select('id, slug, parent_id').order('id').range(a, b)),
  all('subtopic_prerequisites', (a, b) =>
    db
      .from('subtopic_prerequisites')
      .select('subtopic_id, prerequisite_id')
      .order('subtopic_id')
      .range(a, b),
  ),
  all('exercise_skills', (a, b) =>
    db.from('exercise_skills').select('exercise_id, skill_id').order('exercise_id').range(a, b),
  ),
])

// Parents for inheritance: basis skill → its parent, subtopic → its prerequisites.
const parents = new Map<string, string[]>()
for (const s of skills)
  if (s.parent_id) parents.set(skillKey.basis(s.id), [skillKey.basis(s.parent_id)])
for (const p of prereqs) {
  const key = skillKey.subtopic(p.subtopic_id)
  parents.set(key, [...(parents.get(key) ?? []), skillKey.subtopic(p.prerequisite_id)])
}
const slugById = new Map(skills.map((s) => [s.id, s.slug]))

// Events per user and skill, limited like the view my_skill_events (last 40 per skill).
const WINDOW = 40
const byUser = new Map<string, Map<string, SkillEvent[]>>()
for (const e of events) {
  const key = e.skill_id ? skillKey.basis(e.skill_id) : skillKey.subtopic(e.subtopic_id!)
  const user = byUser.get(e.user_id) ?? new Map<string, SkillEvent[]>()
  const list = user.get(key) ?? []
  list.push({
    outcome: Number(e.outcome),
    weight: Number(e.weight),
    difficulty: e.difficulty,
    createdAt: e.created_at,
  })
  user.set(key, list)
  byUser.set(e.user_id, user)
}
for (const user of byUser.values())
  for (const [key, list] of user)
    user.set(key, list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-WINDOW))

// 1. Level distribution + 2. prediction quality (prediction before each event).
const levels: Record<SkillLevel, number> = { unbekannt: 0, wackelt: 0, solide: 0, sicher: 0 }
const bins = Array.from({ length: 10 }, () => ({ n: 0, predicted: 0, observed: 0 }))
let logLoss = 0
let weightSum = 0
const confidentUsersPerSkill = new Map<string, number>()
const eventsPerSkill = new Map<string, number>()
for (const userEvents of byUser.values()) {
  const model = computeSkillModel(userEvents, parents)
  for (const [key, state] of model) {
    const own = userEvents.get(key)
    if (!own) continue
    levels[state.level]++
    eventsPerSkill.set(key, (eventsPerSkill.get(key) ?? 0) + own.length)
    if (state.confidence >= 0.5)
      confidentUsersPerSkill.set(key, (confidentUsersPerSkill.get(key) ?? 0) + 1)
    replay(own, state.start, (p, e) => {
      const q = Math.min(1 - 1e-6, Math.max(1e-6, p))
      logLoss += -e.weight * (e.outcome * Math.log(q) + (1 - e.outcome) * Math.log(1 - q))
      weightSum += e.weight
      const bin = bins[Math.min(9, Math.floor(p * 10))]!
      bin.n += e.weight
      bin.predicted += e.weight * p
      bin.observed += e.weight * e.outcome
    })
  }
}

// 3. Named error skills that are not tagged at the exercise.
const tagged = new Set(tags.map((t) => `${t.exercise_id}:${t.skill_id}`))
const untagged = new Map<string, number>()
for (const e of events)
  if (e.skill_id && !tagged.has(`${e.exercise_id}:${e.skill_id}`)) {
    const k = `${e.exercise_id} → ${slugById.get(e.skill_id) ?? e.skill_id}`
    untagged.set(k, (untagged.get(k) ?? 0) + 1)
  }

// --- output (Markdown) ----------------------------------------------------------------------
const pct = (x: number, total: number) => (total ? `${((100 * x) / total).toFixed(1)} %` : '–')
const totalStates = Object.values(levels).reduce((a, b) => a + b, 0)
console.log(`# Skill-Report (${new Date().toISOString().slice(0, 10)})\n`)
console.log(`${events.length} Ereignisse, ${byUser.size} Nutzer, ${totalStates} Nutzer×Skill\n`)

console.log('## Verteilung der Stufen\n\n| Stufe | Anzahl | Anteil |\n|---|---|---|')
for (const [level, n] of Object.entries(levels))
  console.log(`| ${level} | ${n} | ${pct(n, totalStates)} |`)

console.log('\n## Vorhersagegüte\n')
console.log(
  `Log-Loss (gewichtet): ${weightSum ? (logLoss / weightSum).toFixed(3) : '–'} ` +
    '(Münzwurf = 0,693; kleiner ist besser)\n',
)
console.log('| P vorhergesagt | Gewicht | Ø vorhergesagt | Ø beobachtet |\n|---|---|---|---|')
bins.forEach((b, i) =>
  console.log(
    `| ${i / 10}–${(i + 1) / 10} | ${b.n.toFixed(1)} | ${b.n ? (b.predicted / b.n).toFixed(2) : '–'} | ${b.n ? (b.observed / b.n).toFixed(2) : '–'} |`,
  ),
)

console.log('\n## Fehler-Skill nicht getaggt (Aufgabe → Skill, Anzahl)\n')
if (untagged.size === 0) console.log('keine')
for (const [k, n] of [...untagged].sort((a, b) => b[1] - a[1]).slice(0, 50))
  console.log(`- ${k}: ${n}`)

console.log('\n## Basis-Skills mit wenig Evidenz (Nutzer mit Sicherheit ≥ 0,5 < 3)\n')
console.log('| Skill | Ereignisse | sichere Nutzer |\n|---|---|---|')
for (const s of [...skills].sort((a, b) => a.slug.localeCompare(b.slug))) {
  const key = skillKey.basis(s.id)
  const confident = confidentUsersPerSkill.get(key) ?? 0
  if (confident < 3) console.log(`| ${s.slug} | ${eventsPerSkill.get(key) ?? 0} | ${confident} |`)
}
