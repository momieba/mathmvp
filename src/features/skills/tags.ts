import type { SkillTag } from '../exercises/schema'

/**
 * Skill tags whose slug is not in the catalog, as "<exercise key>: <slug>" (one entry per tag).
 * Schema validation cannot know the catalog, so validate script and import call this.
 */
export function unknownSkillTags(
  exercises: readonly { key: string; skills?: readonly SkillTag[] }[],
  catalogSlugs: ReadonlySet<string>,
): string[] {
  return exercises.flatMap((e) =>
    (e.skills ?? []).filter((t) => !catalogSlugs.has(t.skill)).map((t) => `${e.key}: ${t.skill}`),
  )
}
