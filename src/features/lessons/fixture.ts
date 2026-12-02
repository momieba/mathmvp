import type { Lesson } from './schema'

/** Small valid lesson for tests (the real ones live in drafts/lessons/). */
export const lessonFixture = (over: Partial<Lesson> = {}): Lesson => ({
  subtopic: 'baumdiagramme-zweistufig',
  intro: 'Du wirfst eine Münze zweimal. Ein **Baumdiagramm** zeigt alle Ausgänge.',
  explanation: 'Zeichne für jede Stufe Äste und schreibe die Wahrscheinlichkeiten an die Äste.',
  rule: 'Entlang eines Pfades multiplizierst du die Wahrscheinlichkeiten.',
  examples: [
    {
      prompt: 'Eine Münze wird zweimal geworfen. Wie wahrscheinlich ist $KK$?',
      solution: {
        steps: [
          { note: 'Pfad KK.' },
          { math: 'P(KK) = \\frac12 \\cdot \\frac12', op: '\\cdot', note: 'Produktregel' },
          { math: 'P(KK) = \\frac14' },
        ],
        result: '$\\frac14$',
      },
    },
  ],
  mistakes: ['Nicht addieren, sondern multiplizieren.', 'Die Summe an jedem Knoten ist 1.'],
  source: 'Kernlehrplan, Lernziele des Subthemas.',
  ...over,
})
