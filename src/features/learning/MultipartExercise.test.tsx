import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import type { HandwritingResult, PracticeExercise, SubmitResult } from './api'
import { MultipartExercise } from './MultipartExercise'

const mutate = vi.fn()
const gradeMutate = vi.fn()
let submitState: { isPending: boolean; error: Error | null }

vi.mock('./api', () => ({
  useSubmitPart: () => ({ ...submitState, mutate }),
  useGradeHandwriting: () => ({
    isPending: false,
    error: null,
    mutate: gradeMutate,
    reset: vi.fn(),
  }),
  fetchHint: vi.fn(),
  requestStepHint: vi.fn(),
  revealSolutionStep: vi.fn(),
}))

vi.mock('./HandwritingCanvas', () => ({
  sheetBarClass: '',
  HandwritingCanvas: ({
    onChange,
    action,
    ref,
  }: {
    onChange?: (ink: boolean) => void
    action?: ReactNode
    ref?: { current: unknown }
  }) => {
    if (ref) ref.current = { toImage: () => 'data:image/png;base64,AAAA', isEmpty: () => false }
    return (
      <div data-testid="canvas">
        <button type="button" onClick={() => onChange?.(true)}>
          schreiben
        </button>
        <div role="group" aria-label="Zeichenwerkzeuge">
          {action}
        </div>
      </div>
    )
  },
}))

const exercise: PracticeExercise = {
  id: 'mp1',
  type: 'multipart',
  prompt: 'Ein Fahrrad kostet $480$ €.',
  diagram: null,
  difficulty: 'schwer',
  multipart: true,
  presentation: {
    parts: [
      { type: 'numeric', prompt: 'Preis nach Rabatt?', points: 1, unit: '€' },
      {
        type: 'multiple_choice',
        prompt: 'Welcher Faktor?',
        points: 2,
        dependsOn: [0],
        options: ['$1{,}19$', '$0{,}19$'],
        multi: false,
      },
      { type: 'handwritten', prompt: 'Begründe.', points: 1 },
    ],
  },
}

const result = (correct: boolean): SubmitResult => ({
  correct,
  answer: { value: 408, unit: '€' },
  solution: { steps: [{ math: '480 \\cdot 0{,}85 = 408' }], result: '$408$ €' },
})

const graded: HandwritingResult = {
  status: 'graded',
  steps: [
    {
      studentWork: '$480 \\cdot 0{,}85$',
      verdict: 'correct',
      comment: 'Stimmt.',
      referenceStep: 1,
    },
  ],
  final: { studentValue: '408', verdict: 'correct', comment: '' },
  summary: 'Gut gemacht.',
  ...result(true),
}

/** Lets a mocked mutation answer with `r`. */
const answerWith = (fn: typeof mutate, r: unknown) =>
  fn.mockImplementationOnce((_args, opts: { onSuccess: (r: unknown) => void }) => opts.onSuccess(r))

function renderIt(onResult = vi.fn(), onNext = vi.fn()) {
  render(
    <MemoryRouter>
      <MultipartExercise
        exercise={exercise}
        onNext={onNext}
        arrivedByNext={false}
        onResult={onResult}
        recommendation={null}
        onDismissRecommendation={() => {}}
      />
    </MemoryRouter>,
  )
  return { onResult, onNext }
}

// by position (an accessible-name query would walk into KaTeX output, which jsdom cannot style)
const partItem = (label: string) =>
  screen.getByRole('list', { name: 'Teilaufgaben' }).children[
    label.charCodeAt(0) - 97
  ] as HTMLElement

beforeEach(() => {
  mutate.mockReset()
  gradeMutate.mockReset()
  submitState = { isPending: false, error: null }
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => (cb(), 0))
})
afterEach(() => vi.unstubAllGlobals())

describe('MultipartExercise', () => {
  it('shows the stem and all parts; only the first one is open', () => {
    renderIt()
    expect(screen.getByText(/Fahrrad kostet/)).toBeInTheDocument()
    expect(partItem('a')).toHaveTextContent('Jetzt dran')
    expect(partItem('b')).toHaveTextContent('Noch gesperrt')
    expect(partItem('b')).toHaveTextContent('2 Punkte')
    expect(partItem('b')).toHaveTextContent('Nutzt das Ergebnis aus a)')
    // numbers are written by hand (HANDWRITING_ENABLED), one sheet for the open part only
    expect(screen.getAllByTestId('canvas')).toHaveLength(1)
    expect(within(partItem('a')).getByTestId('canvas')).toBeInTheDocument()
    expect(within(partItem('b')).queryByRole('radio')).toBeNull()
  })

  it('answers part by part with one run id, then shows the points and "Nächste Aufgabe"', () => {
    const { onResult, onNext } = renderIt()
    // a) by hand: graded with part index and run id
    const submitA = within(partItem('a')).getByRole('button', { name: 'Lösung abgeben' })
    expect(submitA).toBeDisabled()
    fireEvent.click(within(partItem('a')).getByRole('button', { name: 'schreiben' }))
    answerWith(gradeMutate, graded)
    fireEvent.click(submitA)
    const gradeArgs = gradeMutate.mock.calls[0]![0]
    expect(gradeArgs).toMatchObject({ exerciseId: 'mp1', kind: 'drawing', part: { index: 0 } })
    const runId = gradeArgs.part.runId
    expect(partItem('a')).toHaveTextContent('Richtig gelöst!')
    expect(screen.getByRole('heading', { name: 'Musterlösung a)' })).toBeInTheDocument()
    expect(partItem('b')).toHaveTextContent('Noch gesperrt')

    // b) multiple choice by click, same run
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu b)' }))
    expect(partItem('b')).toHaveTextContent('Jetzt dran')
    answerWith(mutate, result(false))
    fireEvent.click(within(partItem('b')).getAllByRole('radio')[1]!)
    fireEvent.click(within(partItem('b')).getByRole('button', { name: 'Prüfen' }))
    expect(mutate.mock.calls[0]![0]).toMatchObject({
      partIndex: 1,
      runId,
      answer: { selected: [1] },
    })
    expect(partItem('b')).toHaveTextContent('Nicht richtig')

    // c) "Lösung zeigen" = skipped, counts as not solved
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu c)' }))
    answerWith(mutate, result(false))
    fireEvent.click(within(partItem('c')).getByRole('button', { name: 'Lösung zeigen' }))
    expect(mutate.mock.calls[1]![0]).toMatchObject({ partIndex: 2, answer: { skipped: true } })
    expect(partItem('c')).toHaveTextContent('Lösung angesehen')
    expect(partItem('c')).toHaveTextContent('Richtig ist')

    expect(screen.getByRole('region', { name: 'Ergebnis' })).toHaveTextContent('1 von 4 Punkten.')
    expect(onResult).toHaveBeenCalledExactlyOnceWith(false) // 1/4 < half
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Aufgabe' }))
    expect(onNext).toHaveBeenCalled()
  })

  it('has its own help per part, also in the sheet tool bar', () => {
    renderIt()
    expect(within(partItem('a')).getByRole('region', { name: 'Hilfe' })).toBeInTheDocument()
    expect(within(partItem('b')).queryByRole('region', { name: 'Hilfe' })).toBeNull()
    expect(
      within(screen.getByRole('group', { name: 'Zeichenwerkzeuge' })).getByRole('button', {
        name: 'Hilfe zu a): Wo hänge ich?',
      }),
    ).toBeEnabled()
  })

  it('shows errors and keeps the part open', () => {
    submitState = { isPending: false, error: new Error('Netzwerkfehler.') }
    renderIt()
    expect(screen.getByRole('alert')).toHaveTextContent('Netzwerkfehler.')
    expect(partItem('a')).toHaveTextContent('Jetzt dran')
  })
})
