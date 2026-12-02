import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { HandwritingResult, PracticeExercise } from './api'
import { decodeErrorMessage, ImageError, prepareImage } from './image'
import { fetchHint } from './api'
import { PracticePage } from './PracticePage'

let exercise: PracticeExercise
let gradeState: { data?: HandwritingResult; isPending: boolean; error: Error | null }
const mutate = vi.fn()
const reset = vi.fn()
let submitData: unknown

vi.mock('./api', () => ({
  useSubtopic: () => ({ isPending: false, data: { id: 's1', title: 'Hypotenuse berechnen' } }),
  usePracticeExercises: () => ({ isPending: false, data: [exercise] }),
  useProgress: () => ({ data: new Map() }),
  useSubmitAnswer: () => ({ mutate: vi.fn(), isPending: false, data: submitData, error: null }),
  useGradeHandwriting: () => ({ ...gradeState, mutate, reset }),
  fetchHint: vi.fn(),
  usePrerequisites: () => ({ data: new Map() }),
  usePublishedVideos: () => ({ data: new Map() }),
}))

const { lessonState } = vi.hoisted(() => ({
  lessonState: { data: null as unknown },
}))
vi.mock('@/features/lessons/api', () => ({
  useLesson: () => ({ isPending: false, data: lessonState.data }),
}))

vi.mock('./image', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./image')>()),
  prepareImage: vi.fn(),
}))

vi.mock('./HandwritingCanvas', () => ({
  sheetBarClass: '',
  HandwritingCanvas: ({
    onChange,
    disabled,
    readOnly,
    action,
    ref,
  }: {
    onChange?: (ink: boolean) => void
    disabled?: boolean
    readOnly?: boolean
    action?: ReactNode
    ref?: { current: unknown }
  }) => {
    if (ref) ref.current = { toImage: () => 'data:image/png;base64,AAAA', isEmpty: () => false }
    return (
      <div data-testid="canvas" data-disabled={!!disabled} data-readonly={!!readOnly}>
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

const numeric: PracticeExercise = {
  id: 'e1',
  type: 'numeric',
  prompt: 'Berechne $c$.',
  diagram: null,
  presentation: { unit: 'cm' },
  difficulty: 'leicht',
}

function renderPage() {
  return renderPageWithUnmount().unmount
}

function renderPageWithUnmount() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/app/ueben/hypotenuse']}>
        <Routes>
          <Route path="/app/ueben/:slug" element={<PracticePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const gradedResult: HandwritingResult = {
  status: 'graded',
  correct: false,
  steps: [
    {
      studentWork: '$c^2 = 3^2 + 4^2$',
      verdict: 'correct',
      comment: 'Der Ansatz stimmt.',
      referenceStep: 1,
    },
    {
      studentWork: '$c = 8$',
      verdict: 'incorrect',
      comment: 'Die Wurzel aus 25 ist 5.',
      referenceStep: 2,
    },
    {
      studentWork: '$c^2 = 25$',
      verdict: 'unclear',
      comment: 'Schwer zu lesen.',
      referenceStep: null,
    },
  ],
  final: { studentValue: '8', verdict: 'incorrect', comment: 'Dein Endergebnis stimmt nicht.' },
  summary: 'Fast geschafft.',
  answer: { value: 5, unit: 'cm' },
  solution: { steps: [{ text: 'Rechne $\\sqrt{25}$.' }], result: '$c = 5$' },
}

beforeEach(() => {
  exercise = numeric
  gradeState = { isPending: false, error: null }
  mutate.mockClear()
  reset.mockClear()
  vi.mocked(fetchHint).mockReset()
  submitData = undefined
})

describe('scrolling', () => {
  let scrollTo: ReturnType<typeof vi.spyOn>
  let scrollIntoView: ReturnType<typeof vi.spyOn>
  const reduceMotion = (reduce: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reduce : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  beforeEach(() => {
    scrollTo = vi.spyOn(window, 'scrollTo')
    scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
    reduceMotion(false)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const mcResult = {
    correct: true,
    answer: { correct: [1] },
    solution: { steps: [{ text: 'Rechne.' }], result: '5' },
  }

  it('goes to the top and focuses the task heading after "Nächste Aufgabe", not on first load', () => {
    gradeState = { isPending: false, error: null, data: gradedResult }
    renderPage()
    expect(scrollTo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Aufgabe' }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    expect(screen.getByRole('heading', { name: /Aufgabe, leicht/ })).toHaveFocus()
  })

  it('also does so for multiple choice', () => {
    exercise = {
      ...numeric,
      type: 'multiple_choice',
      presentation: { options: ['3', '5'], multi: false },
    }
    submitData = mcResult
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Aufgabe' }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    expect(screen.getByRole('heading', { name: /Aufgabe, leicht/ })).toHaveFocus()
  })

  it('does not animate with prefers-reduced-motion', () => {
    reduceMotion(true)
    gradeState = { isPending: false, error: null, data: gradedResult }
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Aufgabe' }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
  })

  it('scrolls to the start of the own solution when the handwriting result arrives', () => {
    const { rerender } = renderPageWithUnmount()
    expect(scrollIntoView).not.toHaveBeenCalled()
    gradeState = { isPending: false, error: null, data: gradedResult }
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/app/ueben/hypotenuse']}>
          <Routes>
            <Route path="/app/ueben/:slug" element={<PracticePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const sheet = screen.getByRole('region', { name: 'Antwortbereich' })
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView.mock.contexts[0]).toBe(sheet.parentElement)
  })

  it('does not jump for multiple choice (the result sits right below the options)', () => {
    exercise = {
      ...numeric,
      type: 'multiple_choice',
      presentation: { options: ['3', '5'], multi: false },
    }
    submitData = mcResult
    renderPage()
    expect(scrollIntoView).not.toHaveBeenCalled()
  })
})

describe('PracticePage with handwriting', () => {
  it('shows the drawing surface instead of a result field for numeric tasks', () => {
    renderPage()
    expect(screen.getByTestId('canvas')).toBeInTheDocument()
    expect(screen.queryByLabelText('Deine Antwort')).not.toBeInTheDocument()
    expect(screen.queryByText(/Eine KI korrigiert deine Lösung/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Korrigiert von einer KI/)).not.toBeInTheDocument()
    expect(screen.getByText(/mit der Einheit cm/)).toBeInTheDocument()
  })

  it('puts the task on the sheet for handwriting, but not for multiple choice', () => {
    const { unmount } = renderPageWithUnmount()
    const sheet = screen.getByRole('region', { name: 'Antwortbereich' })
    const task = screen.getByRole('heading', { name: /Aufgabe, leicht/ })
    expect(sheet).toContainElement(task)
    expect(sheet).toContainElement(screen.getByText(/mit der Einheit cm/))
    expect(sheet).toContainElement(screen.getByTestId('canvas'))
    unmount()

    exercise = { ...numeric, type: 'multiple_choice', presentation: { options: ['3', '5'] } }
    renderPage()
    const area = screen.getByRole('region', { name: 'Antwortbereich' })
    expect(area).not.toContainElement(screen.getByRole('heading', { name: /Aufgabe, leicht/ }))
  })

  it('discloses the AI correction only in the result', () => {
    gradeState = { isPending: false, error: null, data: gradedResult }
    renderPage()
    const margin = within(screen.getByRole('region', { name: 'Antwortbereich' }))
    expect(margin.getByText('Korrigiert von einer KI – sie kann sich irren.')).toBeInTheDocument()
    expect(screen.queryByText(/nicht gespeichert/)).not.toBeInTheDocument()
  })

  it('keeps multiple choice as click selection', () => {
    exercise = {
      ...numeric,
      type: 'multiple_choice',
      presentation: { options: ['3', '5'], multi: false },
    }
    renderPage()
    expect(screen.queryByTestId('canvas')).not.toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(2)
  })

  it('shows no paper or margin behind multiple choice options, but still the result note', () => {
    exercise = {
      ...numeric,
      type: 'multiple_choice',
      presentation: { options: ['3', '5'], multi: false },
    }
    submitData = {
      correct: false,
      answer: { correct: [1] },
      solution: { steps: [{ text: 'Rechne.' }], result: '5' },
    }
    renderPage()
    const area = screen.getByRole('region', { name: 'Antwortbereich' })
    expect(area).not.toHaveClass('grid-paper')
    expect(area.closest('.grid-paper')).toBeNull()
    expect(within(area).getByRole('status')).toHaveTextContent('Nicht ganz.')
  })

  it('keeps the paper for numeric tasks', () => {
    renderPage()
    expect(screen.getByRole('region', { name: 'Antwortbereich' })).toHaveClass('grid-paper')
  })

  it('submits the drawing once something is written', () => {
    renderPage()
    const submit = screen.getByRole('button', { name: 'Lösung abgeben' })
    expect(submit).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'schreiben' }))
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    expect(mutate).toHaveBeenCalledWith(
      { exerciseId: 'e1', image: 'data:image/png;base64,AAAA', kind: 'drawing' },
      expect.anything(),
    )
  })

  it('puts the submit button into the tool bar, once, not below the sheet', () => {
    renderPage()
    const submit = screen.getByRole('button', { name: 'Lösung abgeben' })
    expect(screen.getAllByRole('button', { name: 'Lösung abgeben' })).toHaveLength(1)
    expect(
      within(screen.getByRole('group', { name: 'Zeichenwerkzeuge' })).getByRole('button', {
        name: 'Lösung abgeben',
      }),
    ).toBe(submit)
    expect(submit).toHaveAttribute('type', 'submit')
  })

  describe('hints', () => {
    const hintBtn = () => screen.getByRole('button', { name: 'Hinweis anzeigen' })

    it('puts the hint button next to the submit button in the tool bar, once', () => {
      renderPage()
      expect(screen.getAllByRole('button', { name: 'Hinweis anzeigen' })).toHaveLength(1)
      expect(
        within(screen.getByRole('group', { name: 'Zeichenwerkzeuge' })).getByRole('button', {
          name: 'Hinweis anzeigen',
        }),
      ).toBe(hintBtn())
      expect(hintBtn()).toBeEnabled()
    })

    it('opens the hints in a panel, can close and reopen it and asks for more', async () => {
      vi.mocked(fetchHint).mockResolvedValueOnce('Zeichne eine Skizze.')
      vi.mocked(fetchHint).mockResolvedValueOnce('Nutze $a^2+b^2$.')
      vi.mocked(fetchHint).mockResolvedValueOnce(null)
      renderPage()
      fireEvent.click(hintBtn())
      const panel = await screen.findByRole('region', { name: 'Hinweise' })
      expect(panel).toHaveTextContent('Hinweis 1: Zeichne eine Skizze.')
      expect(hintBtn()).toHaveAttribute('aria-expanded', 'true')

      fireEvent.click(within(panel).getByRole('button', { name: 'Noch ein Hinweis' }))
      await waitFor(() => expect(panel).toHaveTextContent('Hinweis 2:'))

      fireEvent.click(screen.getByRole('button', { name: 'Hinweise schließen' }))
      expect(screen.queryByRole('region', { name: 'Hinweise' })).not.toBeInTheDocument()
      fireEvent.click(hintBtn()) // reopens without asking for a new hint
      expect(fetchHint).toHaveBeenCalledTimes(2)
      const again = await screen.findByRole('region', { name: 'Hinweise' })
      expect(again).toHaveTextContent('Hinweis 1:')
      expect(again).toHaveTextContent('Hinweis 2:')

      fireEvent.click(within(again).getByRole('button', { name: 'Noch ein Hinweis' }))
      expect(await within(again).findByText('Keine weiteren Hinweise')).toBeInTheDocument()
      expect(within(again).queryByRole('button', { name: 'Noch ein Hinweis' })).toBeNull()
    })

    it('keeps the hint button in the bar of its own for photos and drops it after the result', () => {
      const { unmount } = renderPageWithUnmount()
      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      expect(
        within(screen.getByRole('group', { name: 'Abgeben' })).getByRole('button', {
          name: 'Hinweis anzeigen',
        }),
      ).toBeEnabled()
      unmount()

      gradeState = { isPending: false, error: null, data: gradedResult }
      renderPage()
      expect(screen.queryByRole('button', { name: 'Hinweis anzeigen' })).not.toBeInTheDocument()
    })

    it('leaves multiple choice with its own hint button', () => {
      exercise = { ...numeric, type: 'multiple_choice', presentation: { options: ['3', '5'] } }
      renderPage()
      expect(screen.getAllByRole('button', { name: 'Hinweis' })).toHaveLength(1)
      expect(screen.queryByRole('button', { name: 'Hinweis anzeigen' })).not.toBeInTheDocument()
    })

    describe('with the correction margin beside the sheet (lg)', () => {
      beforeEach(() => {
        vi.stubGlobal('matchMedia', (query: string) => ({
          matches: true,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }))
      })
      afterEach(() => vi.unstubAllGlobals())

      it('shows the button once in the margin and the panel above it', async () => {
        vi.mocked(fetchHint).mockResolvedValueOnce('Skizze.')
        renderPage()
        expect(screen.getAllByRole('button', { name: 'Hinweis anzeigen' })).toHaveLength(1)
        fireEvent.click(hintBtn())
        const panel = await screen.findByRole('region', { name: 'Hinweise' })
        expect(screen.getByRole('region', { name: 'Antwortbereich' })).toContainElement(panel)
        expect(
          panel.compareDocumentPosition(screen.getByRole('button', { name: 'Lösung abgeben' })) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
      })
    })
  })

  it('moves the submit button into the tool bar of its own for photos and results', () => {
    renderPage()
    fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
    const bar = screen.getByRole('group', { name: 'Abgeben' })
    expect(within(bar).getByRole('button', { name: 'Lösung abgeben' })).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Lösung abgeben' })).toHaveLength(1)
  })

  it('keeps "Nächste Aufgabe" within reach after the correction', () => {
    gradeState = { isPending: false, error: null, data: gradedResult }
    renderPage()
    const bar = screen.getByRole('group', { name: 'Abgeben' })
    expect(within(bar).getByRole('button', { name: 'Nächste Aufgabe' })).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Nächste Aufgabe' })).toHaveLength(1)
  })

  describe('with the correction margin beside the sheet (lg)', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: true,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
    })
    afterEach(() => vi.unstubAllGlobals())

    it('shows the submit button once, in the margin column', () => {
      renderPage()
      const submit = screen.getByRole('button', { name: 'Lösung abgeben' })
      expect(screen.getAllByRole('button', { name: 'Lösung abgeben' })).toHaveLength(1)
      const sheet = screen.getByRole('region', { name: 'Antwortbereich' })
      expect(sheet).toContainElement(submit)
      expect(screen.getByRole('group', { name: 'Zeichenwerkzeuge' })).not.toContainElement(submit)
      expect(submit).toBeDisabled()
      fireEvent.click(screen.getByRole('button', { name: 'schreiben' }))
      expect(submit).toBeEnabled()
    })

    it('shows "Nächste Aufgabe" in the margin after the correction', () => {
      gradeState = { isPending: false, error: null, data: gradedResult }
      renderPage()
      expect(screen.getAllByRole('button', { name: 'Nächste Aufgabe' })).toHaveLength(1)
    })
  })

  it('shows progress while grading and locks the sheet', () => {
    gradeState = { isPending: true, error: null }
    renderPage()
    expect(screen.getByText('Deine Lösung wird gelesen …')).toBeInTheDocument()
    expect(screen.getByTestId('canvas')).toHaveAttribute('data-disabled', 'true')
    expect(screen.getByRole('button', { name: 'Korrigiere …' })).toBeDisabled()
  })

  it('lists correct, wrong and unclear steps, then the correct result', () => {
    gradeState = { isPending: false, error: null, data: gradedResult }
    renderPage()
    expect(screen.getByText('Schritt 1:')).toBeInTheDocument() // correct steps are listed too
    expect(screen.getAllByText('Stimmt').length).toBeGreaterThan(0)
    expect(screen.getByText('Schritt 2:')).toBeInTheDocument()
    expect(screen.getByText('Schritt 3:')).toBeInTheDocument()
    expect(screen.getByText('Die Wurzel aus 25 ist 5.')).toBeInTheDocument()
    // the wrong step already explains it: no extra result line, no summary
    expect(screen.queryByText('Dein Endergebnis stimmt nicht.')).not.toBeInTheDocument()
    expect(screen.queryByText(/Fast geschafft/)).not.toBeInTheDocument()
    expect(screen.getByText(/Richtig ist:/)).toBeInTheDocument()
    // status is carried by text, not by color alone
    expect(screen.getAllByText('Nicht richtig').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Nicht eindeutig').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Musterlösung' })).toBeInTheDocument()
    expect(screen.getByTestId('canvas')).toHaveAttribute('data-readonly', 'true')
    expect(screen.getByRole('button', { name: 'Nächste Aufgabe' })).toBeEnabled()
  })

  it('shows a single note when everything is right', () => {
    gradeState = {
      isPending: false,
      error: null,
      data: {
        ...gradedResult,
        correct: true,
        steps: gradedResult.steps.map((s) => ({ ...s, verdict: 'correct' as const })),
        final: { studentValue: '5', verdict: 'correct', comment: '' },
        summary: 'Super gemacht.',
      },
    }
    renderPage()
    expect(screen.getByText(/Super gemacht/)).toBeInTheDocument()
    expect(screen.queryByText(/Schritt \d:/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Richtig ist:/)).not.toBeInTheDocument()
  })

  it('shows the result line when no step is marked wrong', () => {
    gradeState = {
      isPending: false,
      error: null,
      data: {
        ...gradedResult,
        steps: [gradedResult.steps[0]!],
      },
    }
    renderPage()
    expect(screen.getByText('Dein Endergebnis stimmt nicht.')).toBeInTheDocument()
  })

  it('shows the unreadable state, keeps the sheet editable and lets the student submit again', () => {
    gradeState = {
      isPending: false,
      error: null,
      data: { status: 'unreadable', reason: 'illegible' },
    }
    renderPage()
    expect(
      screen.getByText(/Nicht lesbar – schreib etwas größer und gib nochmal ab\./),
    ).toBeInTheDocument()
    expect(screen.getByText(/zählt nicht als Versuch/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Musterlösung' })).not.toBeInTheDocument()
    expect(screen.getByTestId('canvas')).toHaveAttribute('data-readonly', 'false')
    expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeInTheDocument()
  })

  it('resets the unreadable note when the student writes again', () => {
    gradeState = {
      isPending: false,
      error: null,
      data: { status: 'unreadable', reason: 'empty' },
    }
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'schreiben' }))
    expect(reset).toHaveBeenCalled()
  })

  it('shows grading errors with their instruction', () => {
    gradeState = {
      isPending: false,
      error: new Error(
        'Zu viele Korrekturen in kurzer Zeit. Warte eine Minute und gib dann noch einmal ab.',
      ),
    }
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('Warte eine Minute')
  })
  describe('photo', () => {
    const pickFile = (testId: string) =>
      fireEvent.change(screen.getByTestId(testId), {
        target: { files: [new File(['x'], 'rechnung.jpg', { type: 'image/jpeg' })] },
      })

    it('switches between drawing and photo and keeps the drawing surface mounted', () => {
      renderPage()
      fireEvent.click(screen.getByRole('button', { name: 'schreiben' }))
      const canvas = screen.getByTestId('canvas')
      expect(screen.getByRole('tab', { name: 'Zeichnen' })).toHaveAttribute('aria-selected', 'true')

      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      expect(screen.getByRole('tab', { name: 'Foto' })).toHaveAttribute('aria-selected', 'true')
      expect(
        screen.getByText('Nur deinen Rechenweg fotografieren – keine Gesichter oder Namen.'),
      ).toBeVisible()
      expect(canvas).not.toBeVisible()
      expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeDisabled()

      fireEvent.click(screen.getByRole('tab', { name: 'Zeichnen' }))
      expect(screen.getByTestId('canvas')).toBe(canvas)
      expect(canvas).toBeVisible()
      expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeEnabled()
      expect(mutate).not.toHaveBeenCalled()
    })

    it('offers camera and gallery inputs', () => {
      renderPage()
      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      expect(screen.getByRole('button', { name: 'Foto aufnehmen' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Bild auswählen' })).toBeEnabled()
      expect(screen.getByTestId('photo-camera')).toHaveAttribute('capture', 'environment')
      expect(screen.getByTestId('photo-gallery')).not.toHaveAttribute('capture')
    })

    it('shows a preview and submits it as kind photo', async () => {
      vi.mocked(prepareImage).mockResolvedValue('data:image/jpeg;base64,BBBB')
      renderPage()
      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      pickFile('photo-camera')
      expect(await screen.findByAltText(/Vorschau/)).toHaveAttribute(
        'src',
        'data:image/jpeg;base64,BBBB',
      )
      expect(screen.getByRole('button', { name: 'Neues Foto' })).toBeInTheDocument()
      const submit = screen.getByRole('button', { name: 'Lösung abgeben' })
      expect(submit).toBeEnabled()
      fireEvent.click(submit)
      expect(mutate).toHaveBeenCalledWith(
        { exerciseId: 'e1', image: 'data:image/jpeg;base64,BBBB', kind: 'photo' },
        expect.anything(),
      )
    })

    it('explains an undecodable image and does not enable submitting', async () => {
      vi.mocked(prepareImage).mockRejectedValue(new ImageError(decodeErrorMessage))
      renderPage()
      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      pickFile('photo-gallery')
      expect(await screen.findByRole('alert')).toHaveTextContent(decodeErrorMessage)
      expect(screen.queryByAltText(/Vorschau/)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeDisabled()
    })

    it('blocks the old photo while a new one is prepared', async () => {
      let resolve!: (v: string) => void
      vi.mocked(prepareImage)
        .mockResolvedValueOnce('data:image/jpeg;base64,OLD')
        .mockReturnValueOnce(new Promise<string>((r) => (resolve = r)))
      renderPage()
      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      pickFile('photo-camera')
      await screen.findByAltText(/Vorschau/)
      expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeEnabled()
      pickFile('photo-camera')
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeDisabled(),
      )
      resolve('data:image/jpeg;base64,NEW')
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeEnabled(),
      )
    })

    it('drops the photo after an unreadable result so a new one is needed', async () => {
      vi.mocked(prepareImage).mockResolvedValue('data:image/jpeg;base64,BBBB')
      mutate.mockImplementationOnce((_args, opts) =>
        opts?.onSuccess?.({ status: 'unreadable', reason: 'photo_quality' }),
      )
      renderPage()
      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      pickFile('photo-camera')
      await screen.findByAltText(/Vorschau/)
      fireEvent.click(screen.getByRole('button', { name: 'Lösung abgeben' }))
      await waitFor(() => expect(screen.queryByAltText(/Vorschau/)).not.toBeInTheDocument())
      expect(screen.getByRole('button', { name: 'Lösung abgeben' })).toBeDisabled()
    })

    it('shows photo tips in the unreadable state', async () => {
      gradeState = {
        isPending: false,
        error: null,
        data: { status: 'unreadable', reason: 'photo_quality' },
      }
      renderPage()
      fireEvent.click(screen.getByRole('tab', { name: 'Foto' }))
      await waitFor(() =>
        expect(screen.getByText(/Nicht lesbar – mach ein neues Foto/)).toBeInTheDocument(),
      )
      expect(screen.getByText(/gutem Licht, halte die Kamera gerade/)).toBeInTheDocument()
      expect(screen.getByText(/zählt nicht als Versuch/)).toBeInTheDocument()
    })
  })
})
