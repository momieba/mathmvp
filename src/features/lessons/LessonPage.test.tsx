import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { lessonContentSchema, type LessonContent } from './schema'
import { splitLesson } from './schema'
import { lessonFixture } from './fixture'
import { LessonPage } from './LessonPage'

const state = vi.hoisted(() => ({
  lesson: { isPending: false, isSuccess: true, error: null, data: null as unknown },
}))

vi.mock('./api', () => ({ useLesson: () => state.lesson }))
vi.mock('@/features/learning/api', () => ({
  useSubtopic: () => ({
    isPending: false,
    data: { id: 's1', title: 'Pfadregeln', topics: { slug: 'baum', title: 'Baumdiagramme' } },
  }),
}))

const content: LessonContent = lessonContentSchema.parse(splitLesson(lessonFixture()).content)

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/app/lernen/pfadregeln']}>
      <Routes>
        <Route path="/app/lernen/:slug" element={<LessonPage />} />
        <Route path="/app/ueben/:slug" element={<p>Übungsseite</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('LessonPage', () => {
  it('renders all parts of the lesson', () => {
    state.lesson = {
      isPending: false,
      isSuccess: true,
      error: null,
      data: {
        ...content,
        diagram: { kind: 'table', header: ['Ausgang', 'P'], rows: [['K', '1/2']] },
        examples: [
          {
            prompt: 'Beispielaufgabe mit $x$.',
            diagram: { kind: 'table', header: ['Kopf', 'Zahl'], rows: [['1', '2']] },
            solution: content.examples[0]!.solution,
          },
        ],
      },
    }
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Pfadregeln' })).toBeInTheDocument()
    expect(screen.getByText(/Du wirfst eine Münze zweimal/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'So geht’s' })).toBeInTheDocument()
    expect(screen.getByText(/Zeichne für jede Stufe Äste/)).toBeInTheDocument()
    // Rule highlighted as its own region.
    const rule = screen.getByRole('complementary', { name: 'Merke dir' })
    expect(within(rule).getByText(/Entlang eines Pfades/)).toBeInTheDocument()
    // Example with a diagram, worked solution on the blackboard sheet.
    expect(screen.getByRole('heading', { name: 'Beispiel' })).toBeInTheDocument()
    expect(screen.getByText(/Beispielaufgabe mit/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Rechenweg' })).toBeInTheDocument()
    expect(screen.getByText('Ergebnis:')).toBeInTheDocument()
    expect(screen.getByText('Pfad KK.')).toBeInTheDocument()
    expect(screen.getAllByRole('table')).toHaveLength(2) // lesson diagram + example diagram
    // Typical mistakes.
    expect(screen.getByRole('heading', { name: 'Typische Fehler' })).toBeInTheDocument()
    expect(screen.getByText(/Nicht addieren, sondern multiplizieren/)).toBeInTheDocument()
    // No video placeholder.
    expect(screen.queryByText(/video/i)).not.toBeInTheDocument()
  })

  it('"Jetzt üben" leads to the exercises without bouncing back (direkt)', () => {
    state.lesson = { isPending: false, isSuccess: true, error: null, data: content }
    renderPage()
    expect(screen.getByRole('link', { name: 'Jetzt üben' })).toHaveAttribute(
      'href',
      '/app/ueben/pfadregeln?direkt=1',
    )
    expect(screen.getByRole('link', { name: /Baumdiagramme/ })).toHaveAttribute(
      'href',
      '/app/thema/baum',
    )
  })

  it('numbers the examples when there are two', () => {
    state.lesson = {
      isPending: false,
      isSuccess: true,
      error: null,
      data: { ...content, examples: [content.examples[0]!, content.examples[0]!] },
    }
    renderPage()
    expect(screen.getByRole('heading', { name: 'Beispiel 1' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Beispiel 2' })).toBeInTheDocument()
  })

  it('without a lesson: forwards to the practice page', () => {
    state.lesson = { isPending: false, isSuccess: true, error: null, data: null }
    renderPage()
    expect(screen.getByText('Übungsseite')).toBeInTheDocument()
  })

  it('shows a loading state, then nothing else', () => {
    state.lesson = { isPending: true, isSuccess: false, error: null, data: null }
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Die Erklärung wird geladen')
  })
})
