import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { PracticeExercise } from './api'
import { PracticePage } from './PracticePage'

const state = vi.hoisted(() => ({
  lesson: null as unknown,
  progress: new Map<string, { score: number; attemptCount: number; recentExerciseIds: string[] }>(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/lessons/api', () => ({
  useLesson: () => ({ isPending: false, data: state.lesson }),
}))

const exercise: PracticeExercise = {
  id: 'e1',
  type: 'multiple_choice',
  prompt: 'Welche Aussage stimmt?',
  diagram: null,
  presentation: { options: ['A', 'B'] },
  difficulty: 'leicht',
}

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  useSubtopic: () => ({
    isPending: false,
    data: { id: 's1', title: 'Hypotenuse berechnen', topics: { slug: 't', title: 'Pythagoras' } },
  }),
  usePracticeExercises: () => ({ isPending: false, data: [exercise] }),
  useProgress: () => ({ isPending: false, data: state.progress }),
  usePrerequisites: () => ({ data: new Map() }),
  usePublishedVideos: () => ({ data: new Map() }),
}))

function renderAt(url: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/app/ueben/:slug" element={<PracticePage />} />
          <Route path="/app/lernen/:slug" element={<p>Lernseite</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const attempted = new Map([['s1', { score: 25, attemptCount: 1, recentExerciseIds: ['e1'] }]])

beforeEach(() => {
  state.lesson = null
  state.progress = new Map()
})

describe('PracticePage and the lesson page', () => {
  it('without a lesson: practises directly, no link to an explanation', async () => {
    renderAt('/app/ueben/hypotenuse')
    expect(await screen.findByText('Welche Aussage stimmt?')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Erklärung ansehen/ })).not.toBeInTheDocument()
  })

  it('first visit with a lesson: lands on the lesson page', () => {
    state.lesson = { intro: 'x' }
    renderAt('/app/ueben/hypotenuse')
    expect(screen.getByText('Lernseite')).toBeInTheDocument()
    expect(screen.queryByText('Welche Aussage stimmt?')).not.toBeInTheDocument()
  })

  it('"Jetzt üben" (?direkt) skips the lesson even without attempts', async () => {
    state.lesson = { intro: 'x' }
    renderAt('/app/ueben/hypotenuse?direkt=1')
    expect(await screen.findByText('Welche Aussage stimmt?')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Erklärung ansehen/ })).toHaveAttribute(
      'href',
      '/app/lernen/hypotenuse',
    )
  })

  it('after the first attempts: practises directly, lesson stays reachable', async () => {
    state.lesson = { intro: 'x' }
    state.progress = attempted
    renderAt('/app/ueben/hypotenuse')
    expect(await screen.findByText('Welche Aussage stimmt?')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Erklärung ansehen/ })).toBeInTheDocument()
  })
})
