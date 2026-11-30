import { render, screen } from '@testing-library/react'
import { HandwritingNotes, Solution, type Graded, type Result } from './Feedback'
import { marksOf } from './feedbackText'

const base: Graded = {
  status: 'graded',
  correct: false,
  steps: [
    { studentWork: '$m = 2$', verdict: 'correct', comment: 'Steigung richtig', referenceStep: 1 },
    { studentWork: '$b = -3$', verdict: 'correct', comment: '', referenceStep: 3 },
  ],
  final: { studentValue: null, verdict: 'missing', comment: 'Die Funktionsgleichung fehlt noch.' },
  summary: '',
  answer: {},
  solution: { steps: [], result: '$f(x) = 2x - 3$' },
}

describe('HandwritingNotes', () => {
  it('shows correct steps with a check, the missing result neutral, and "almost" wording', () => {
    const { container } = render(<HandwritingNotes result={base} />)
    expect(container.querySelectorAll('[data-status="correct"]')).toHaveLength(2)
    expect(screen.getByText('Steigung richtig')).toBeInTheDocument()
    expect(screen.getByText('Stimmt.')).toBeInTheDocument() // fallback without comment
    expect(container.querySelectorAll('[data-status="missing"]')).toHaveLength(2)
    expect(container.querySelector('[data-status="wrong"]')).toBeNull()
    expect(screen.getByText(/Fast geschafft/)).toBeInTheDocument()
    expect(screen.queryByText(/Nicht ganz/)).toBeNull()
  })

  it('marks wrong steps with a cross and keeps "Nicht ganz." next to correct ones', () => {
    const result: Graded = {
      ...base,
      steps: [
        base.steps[0]!,
        { studentWork: '$b = 3$', verdict: 'incorrect', comment: 'Vorzeichen', referenceStep: 3 },
      ],
      final: { studentValue: '3', verdict: 'incorrect', comment: '' },
    }
    const { container } = render(<HandwritingNotes result={result} />)
    expect(container.querySelectorAll('[data-status="correct"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-status="wrong"]')).toHaveLength(2)
    expect(screen.getByText(/Nicht ganz/)).toBeInTheDocument()
    expect(screen.queryByText(/Fast geschafft/)).toBeNull()
  })

  it('shows the yellow presentation tip only for tidy = false', () => {
    const tip = { tidy: false, comment: 'Schreib die Schritte untereinander.' }
    const { rerender } = render(<HandwritingNotes result={{ ...base, presentation: tip }} />)
    expect(screen.getByText('Tipp zur Darstellung')).toBeInTheDocument()
    expect(screen.getByText('Schreib die Schritte untereinander.')).toBeInTheDocument()
    rerender(<HandwritingNotes result={{ ...base, correct: true, presentation: tip }} />)
    expect(screen.getByText('Tipp zur Darstellung')).toBeInTheDocument()
    rerender(<HandwritingNotes result={{ ...base, presentation: { tidy: true, comment: '' } }} />)
    expect(screen.queryByText('Tipp zur Darstellung')).toBeNull()
    rerender(<HandwritingNotes result={{ ...base, presentation: null }} />)
    expect(screen.queryByText('Tipp zur Darstellung')).toBeNull()
    rerender(<HandwritingNotes result={base} />)
    expect(screen.queryByText('Tipp zur Darstellung')).toBeNull()
  })
})

describe('HandwritingNotes for a solved task', () => {
  const solved: Graded = {
    ...base,
    correct: true,
    steps: [
      { studentWork: '$m = 3$', verdict: 'correct', comment: 'Steigung richtig', referenceStep: 1 },
      {
        studentWork: '$-9 = -7$',
        verdict: 'unclear',
        comment: 'Gemeint ist $2 - 9 = -7$ – stimmt.',
        referenceStep: 2,
      },
    ],
    final: { studentValue: '$g(x) = 3x - 7$', verdict: 'correct', comment: '' },
    summary: 'Gut gerechnet.',
    presentation: { tidy: false, comment: 'Schreib Nebenrechnungen so, dass sie stimmen.' },
  }

  it('shows "Richtig gelöst!" with a check, notation remarks neutral and the yellow tip', () => {
    const { container } = render(<HandwritingNotes result={solved} />)
    expect(screen.getByText('Richtig gelöst!')).toBeInTheDocument()
    expect(container.querySelector('[data-status="wrong"]')).toBeNull()
    expect(container.querySelectorAll('[data-status="unclear"]')).toHaveLength(1)
    expect(screen.queryByText(/Nicht ganz/)).toBeNull()
    expect(screen.getByText('Tipp zur Darstellung')).toBeInTheDocument()
  })

  it('does not draw red underlines for notation remarks (unclear), only for real errors', () => {
    const box: [number, number, number, number] = [1, 2, 3, 4]
    const marks = marksOf(solved.steps.map((st) => ({ ...st, box })))
    expect(marks.map((m) => m.kind)).toEqual(['correct'])
  })
})

describe('marksOf', () => {
  it('marks correct steps with checks and wrong ones with underlines, only with a box', () => {
    const box: [number, number, number, number] = [1, 2, 3, 4]
    expect(
      marksOf([
        { studentWork: 'a', verdict: 'correct', comment: '', referenceStep: 1, box },
        { studentWork: 'b', verdict: 'incorrect', comment: '', referenceStep: 2, box },
        { studentWork: 'c', verdict: 'correct', comment: '', referenceStep: 3, box: null },
        { studentWork: 'd', verdict: 'unclear', comment: '', referenceStep: 4, box },
      ]),
    ).toEqual([
      { box, label: 1, kind: 'correct' },
      { box, label: 2, kind: 'wrong' },
    ])
  })
})

describe('Solution', () => {
  const solution = (steps: Result['solution']['steps']) => ({ steps, result: '$x = 3$' })

  it('keeps free-text steps as a numbered list', () => {
    const { container } = render(
      <Solution result={{ solution: solution([{ text: 'Rechne $1+1$' }]) }} />,
    )
    expect(container.querySelector('ol > li > span.casual')?.textContent).toBe('1')
    expect(container.querySelector('.katex')).not.toBeNull()
  })

  it('shows blackboard lines in reading order: equation, operation, note', () => {
    const { container } = render(
      <Solution
        result={{
          solution: solution([
            { note: 'Du setzt $f(x) = 0$.' },
            { math: '3x - 9 = 0', op: '+9', note: 'Du addierst 9.' },
            { math: 'x = 3' },
          ]),
        }}
      />,
    )
    const items = container.querySelectorAll('ol > li')
    expect(items).toHaveLength(3)
    expect(items[0]!.textContent).toContain('Du setzt')
    const line = items[1]!
    const text = line.textContent ?? ''
    expect(text.indexOf('Umformung')).toBeLessThan(text.indexOf('Du addierst 9.'))
    // split at "=": left part and "= 0" are separate cells
    expect(line.querySelectorAll('.katex')).toHaveLength(3)
    expect(screen.getByText('Ergebnis:')).toBeInTheDocument()
  })
})
