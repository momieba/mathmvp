import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { PracticeExercise, SubmitResult } from './api'
import { MultipartExercise } from './MultipartExercise'

const mutate = vi.fn()
let submitState: { isPending: boolean; error: Error | null }

vi.mock('./api', () => ({
  useSubmitPart: () => ({ ...submitState, mutate }),
  fetchHint: vi.fn(),
  requestStepHint: vi.fn(),
  revealSolutionStep: vi.fn(),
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

/** Lets the mocked mutation answer with `r`. */
const answerWith = (r: SubmitResult) =>
  mutate.mockImplementationOnce((_args, opts: { onSuccess: (r: SubmitResult) => void }) =>
    opts.onSuccess(r),
  )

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

// by position (an accessible-name query would walk into <details>, which jsdom cannot style)
const partItem = (label: string) =>
  screen.getByRole('list', { name: 'Teilaufgaben' }).children[
    label.charCodeAt(0) - 97
  ] as HTMLElement

beforeEach(() => {
  mutate.mockReset()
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
    expect(
      within(partItem('a')).getByRole('textbox', { name: 'Deine Antwort zu a)' }),
    ).toBeEnabled()
    expect(within(partItem('b')).queryByRole('radio')).toBeNull()
  })

  it('answers part by part with one run id, then shows the points and "Nächste Aufgabe"', () => {
    const { onResult, onNext } = renderIt()
    answerWith(result(true))
    fireEvent.change(screen.getByRole('textbox', { name: 'Deine Antwort zu a)' }), {
      target: { value: '408' },
    })
    fireEvent.click(within(partItem('a')).getByRole('button', { name: 'Prüfen' }))
    const first = mutate.mock.calls[0]![0]
    expect(first).toMatchObject({ exerciseId: 'mp1', partIndex: 0, answer: { value: '408' } })
    expect(partItem('a')).toHaveTextContent('Richtig')
    expect(screen.getByRole('heading', { name: 'Musterlösung a)' })).toBeInTheDocument()
    expect(partItem('b')).toHaveTextContent('Noch gesperrt')

    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu b)' }))
    expect(partItem('b')).toHaveTextContent('Jetzt dran')
    answerWith(result(false))
    fireEvent.click(within(partItem('b')).getAllByRole('radio')[1]!)
    fireEvent.click(within(partItem('b')).getByRole('button', { name: 'Prüfen' }))
    expect(mutate.mock.calls[1]![0]).toMatchObject({
      partIndex: 1,
      runId: first.runId,
      answer: { selected: [1] },
    })
    expect(partItem('b')).toHaveTextContent('Nicht richtig')

    // handwritten part (stage 4 not yet): only "Lösung zeigen" = skipped, counts as not solved
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu c)' }))
    expect(within(partItem('c')).queryByRole('button', { name: 'Prüfen' })).toBeNull()
    answerWith(result(false))
    fireEvent.click(within(partItem('c')).getByRole('button', { name: 'Lösung zeigen' }))
    expect(mutate.mock.calls[2]![0]).toMatchObject({ partIndex: 2, answer: { skipped: true } })
    expect(partItem('c')).toHaveTextContent('Lösung angesehen')
    expect(partItem('c')).toHaveTextContent('Richtig ist')

    expect(screen.getByRole('region', { name: 'Ergebnis' })).toHaveTextContent('1 von 4 Punkten.')
    expect(onResult).toHaveBeenCalledExactlyOnceWith(false) // 1/4 < half
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Aufgabe' }))
    expect(onNext).toHaveBeenCalled()
  })

  it('has its own help per part', () => {
    renderIt()
    expect(within(partItem('a')).getByRole('region', { name: 'Hilfe' })).toBeInTheDocument()
    expect(within(partItem('b')).queryByRole('region', { name: 'Hilfe' })).toBeNull()
  })

  it('shows errors and keeps the part open', () => {
    submitState = { isPending: false, error: new Error('Netzwerkfehler.') }
    renderIt()
    expect(screen.getByRole('alert')).toHaveTextContent('Netzwerkfehler.')
    expect(partItem('a')).toHaveTextContent('Jetzt dran')
  })
})
