/**
 * Skill model switches (docs/specs/2026-11-25-skill-modell-und-wiederholung.md, stage 6).
 * Both stay off until `npm run skills:report` shows the model predicts well enough – the user
 * decides from the report.
 */

/** Adaptive exercise selection (promotion bonus, frustration brake) – invisible for students. */
export const ADAPTIVE_SELECTION_ENABLED = false

/** Skill names/levels in the UI: basis-skill recommendations and "Deine Baustellen". */
export const SKILL_INSIGHTS_ENABLED = false
