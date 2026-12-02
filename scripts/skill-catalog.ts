import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { skillCatalogSchema } from '../src/features/skills/schema'

/** Slugs of all skills in drafts/skills/*.json (invalid files are reported by drafts:validate). */
export function loadCatalogSlugs(dir = join('drafts', 'skills')): Set<string> {
  const slugs = new Set<string>()
  let files: string[] = []
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return slugs
  }
  for (const f of files) {
    const parsed = skillCatalogSchema.safeParse(JSON.parse(readFileSync(join(dir, f), 'utf8')))
    if (parsed.success) for (const s of parsed.data.skills) slugs.add(s.slug)
  }
  return slugs
}
