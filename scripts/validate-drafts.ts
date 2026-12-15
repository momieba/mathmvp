/**
 * Validates draft JSON files against the shared Zod schemas.
 * Usage: npm run drafts:validate [-- <file-or-dir> ...]   (default: drafts/)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { z } from 'zod'
import { curriculumDraftSchema } from '../src/features/curriculum/schema'
import { followUpProblems } from '../src/features/exercises/followUp'
import { exerciseDraftFileSchema, isMultipart, partLabel } from '../src/features/exercises/schema'
import { lessonFileProblem, lessonSchema, type Lesson } from '../src/features/lessons/schema'
import { skillCatalogSchema } from '../src/features/skills/schema'
import { unknownSkillTags } from '../src/features/skills/tags'
import { loadCatalogSlugs } from './skill-catalog'

function collect(path: string): string[] {
  if (statSync(path).isDirectory()) return readdirSync(path).flatMap((f) => collect(join(path, f)))
  return path.endsWith('.json') ? [path] : []
}

function schemaFor(file: string) {
  if (file.includes(`${sep}curriculum${sep}`) || file.includes('/curriculum/'))
    return curriculumDraftSchema
  if (file.includes(`${sep}exercises${sep}`) || file.includes('/exercises/'))
    return exerciseDraftFileSchema
  if (file.includes(`${sep}skills${sep}`) || file.includes('/skills/')) return skillCatalogSchema
  if (file.includes(`${sep}lessons${sep}`) || file.includes('/lessons/')) return lessonSchema
  return null
}

const targets = process.argv.slice(2)
const files = (targets.length ? targets : ['drafts']).flatMap(collect)
let failed = 0
const catalogSlugs = loadCatalogSlugs()

for (const file of files) {
  const schema = schemaFor(file)
  if (!schema) {
    console.warn(`SKIP  ${file} (not under curriculum/, exercises/, skills/ or lessons/)`)
    continue
  }
  let data: unknown
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    failed++
    console.error(`FAIL  ${file}\n  invalid JSON: ${(e as Error).message}`)
    continue
  }
  const result = schema.safeParse(data)
  const exercises =
    result.success && schema === exerciseDraftFileSchema
      ? (result.data as z.infer<typeof exerciseDraftFileSchema>).exercises
      : []
  // Exercise tags must exist in the skill catalog (the schema alone cannot know it).
  const unknownTags = unknownSkillTags(exercises, catalogSlugs)
  // Follow-up expressions of sub-tasks must reproduce the part answers (needs mathjs → not in the schema).
  const followUps = followUpProblems(exercises)
  const nameProblem =
    result.success && schema === lessonSchema
      ? lessonFileProblem(file, result.data as Lesson)
      : null
  if (nameProblem) {
    failed++
    console.error(`FAIL  ${file}\n  ${nameProblem}`)
  } else if (result.success && unknownTags.length) {
    failed++
    console.error(`FAIL  ${file}
  unknown skill tags (not in drafts/skills): ${unknownTags.join(', ')}`)
  } else if (result.success && followUps.length) {
    failed++
    console.error(`FAIL  ${file}\n  followUp: ${followUps.join('; ')}`)
  } else if (result.success) {
    console.log(`OK    ${file}`)
    // Overview of exercises with sub-tasks: parts, types, points.
    for (const e of exercises.filter(isMultipart))
      console.log(
        `      ${e.key}: ${e.parts.length} Teile – ${e.parts
          .map(
            (p, i) =>
              `${partLabel(i)}) ${p.type} ${p.points} BE${p.dependsOn ? ` ← ${p.dependsOn.map(partLabel).join(',')}` : ''}`,
          )
          .join(' · ')}`,
      )
  } else {
    failed++
    console.error(`FAIL  ${file}\n${z.prettifyError(result.error)}`)
  }
}

console.log(`\n${files.length - failed}/${files.length} valid`)
process.exit(failed ? 1 : 0)
