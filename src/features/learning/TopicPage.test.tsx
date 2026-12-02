import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TopicPage } from './TopicPage'

const state = vi.hoisted(() => ({
  progress: new Map<string, { score: number; attemptCount: number; recentExerciseIds: string[] }>(),
  lessons: new Set<string>(),
}))

const sub = (n: number, stage: string) => ({
  id: `s${n}`,
  slug: `sub-${n}`,
  title: `Abschnitt ${n}`,
  stage,
  sortOrder: n,
})

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/lessons/api', () => ({
  useLessonAvailability: () => ({ isPending: false, data: state.lessons }),
}))
vi.mock('./exam/api', () => ({ useExamHistory: () => ({ data: [] }) }))
vi.mock('./api', () => ({
  useTopic: () => ({
    isPending: false,
    error: null,
    data: {
      id: 't1',
      slug: 'thema',
      title: 'Ein Thema',
      description: 'Beschreibung.',
      subtopics: [sub(1, 'einstieg'), sub(2, 'grundlagen'), sub(3, 'anwendung')],
    },
  }),
  useMyTopics: () => ({ data: [{ id: 't1' }] }),
  useProgress: () => ({ data: state.progress }),
  usePrerequisites: () => ({ data: new Map() }),
  usePublishedVideos: () => ({ data: new Map() }),
  useAddTopic: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveTopic: () => ({ mutate: vi.fn(), isPending: false }),
}))

const p = (score: number, attemptCount = 6) => ({ score, attemptCount, recentExerciseIds: [] })
const setProgress = (entries: [string, ReturnType<typeof p>][]) => {
  state.progress = new Map(entries)
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/app/thema/thema']}>
      <Routes>
        <Route path="/app/thema/:slug" element={<TopicPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  state.progress = new Map()
  state.lessons = new Set()
})

describe('TopicPage as learning path', () => {
  it('shows "Weiter mit" for the first section that does not sit yet', () => {
    setProgress([
      ['s1', p(80)],
      ['s2', p(30)],
    ])
    renderPage()
    expect(screen.getByRole('heading', { name: /Weiter mit:\s*Abschnitt 2/ })).toBeInTheDocument()
    const steps = screen.getAllByRole('listitem').filter((li) => li.closest('ol'))
    // 3 sections + exam as the last step
    expect(steps.slice(0, 4)).toHaveLength(4)
    expect(within(steps[0]!).getByText('Sitzt')).toBeInTheDocument()
    expect(within(steps[1]!).getByText('Als Nächstes')).toBeInTheDocument()
    expect(within(steps[2]!).getByText('Noch offen')).toBeInTheDocument()
    expect(within(steps[3]!).getByRole('heading', { name: 'Prüfung' })).toBeInTheDocument()
  })

  it('every section is a link; no lesson yet → straight to the exercises', () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'Abschnitt 3' })).toHaveAttribute(
      'href',
      '/app/ueben/sub-3',
    )
    expect(screen.getByRole('link', { name: 'Üben starten' })).toHaveAttribute(
      'href',
      '/app/ueben/sub-1',
    )
  })

  it('first visit with a lesson: the lesson comes first, practising stays possible', () => {
    state.lessons = new Set(['s1', 's2'])
    setProgress([['s2', p(30, 2)]])
    renderPage()
    expect(screen.getByRole('link', { name: 'Mit der Erklärung starten' })).toHaveAttribute(
      'href',
      '/app/lernen/sub-1',
    )
    expect(screen.getByRole('link', { name: 'Gleich üben' })).toHaveAttribute(
      'href',
      '/app/ueben/sub-1?direkt=1',
    )
    // Section 2 already practised: "Üben" plus a separate link to the lesson.
    const step2 = screen.getAllByRole('listitem')[1]!
    expect(within(step2).getByRole('link', { name: 'Üben' })).toHaveAttribute(
      'href',
      '/app/ueben/sub-2',
    )
    expect(within(step2).getByRole('link', { name: /Erklärung/ })).toHaveAttribute(
      'href',
      '/app/lernen/sub-2',
    )
  })

  it('highlights the exam only when all sections sit reasonably', () => {
    setProgress([
      ['s1', p(80)],
      ['s2', p(45, 4)],
    ])
    renderPage()
    expect(screen.queryByText(/Du bist so weit/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Prüfung starten' })).toBeInTheDocument()
  })

  it('exam ready: note shown and the card points to the exam when everything sits', () => {
    setProgress([
      ['s1', p(80)],
      ['s2', p(75)],
      ['s3', p(100, 10)],
    ])
    renderPage()
    expect(screen.getByText(/Du bist so weit/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Alle Abschnitte sitzen' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Zur Prüfung' })).toHaveAttribute(
      'href',
      '/app/thema/thema/pruefung',
    )
  })

  it('keeps removing the topic available', () => {
    renderPage()
    expect(screen.getByRole('button', { name: 'Aus meinen Themen entfernen' })).toBeInTheDocument()
  })
})
