import { partLabel, type SkillTag } from '../exercises/schema'

type Tagged = { skills?: readonly SkillTag[] }

/**
 * Skill tags whose slug is not in the catalog, as "<exercise key>: <slug>" (one entry per tag;
 * tags of sub-tasks as "<key> b): <slug>"). Schema validation cannot know the catalog, so validate
 * script and import call this.
 */
export function unknownSkillTags(
  exercises: readonly (Tagged & { key: string; parts?: readonly Tagged[] })[],
  catalogSlugs: ReadonlySet<string>,
): string[] {
  const unknown = (tagged: Tagged, where: string) =>
    (tagged.skills ?? [])
      .filter((t) => !catalogSlugs.has(t.skill))
      .map((t) => `${where}: ${t.skill}`)
  return exercises.flatMap((e) => [
    ...unknown(e, e.key),
    ...(e.parts ?? []).flatMap((p, i) => unknown(p, `${e.key} ${partLabel(i)})`)),
  ])
}
