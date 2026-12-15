import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { fetchHint, requestStepHint, revealSolutionStep } from './api'
import { HelpSection } from './HelpSection'
import { useHelp, type HelpSource } from './useHelp'

vi.mock('./api', () => ({
  fetchHint: vi.fn(),
  requestStepHint: vi.fn(),
  revealSolutionStep: vi.fn(),
}))

/** Help with a fake drawing: "weiterschreiben" changes it, "leeren" removes it. */
function Harness({ initialInk = true }: { initialInk?: boolean }) {
  const [version, setVersion] = useState(initialInk ? 1 : 0)
  const source: HelpSource =
    version > 0 ? { kind: 'drawing', version, getImage: () => 'data:image/png;base64,AAAA' } : null
  const help = useHelp({ exerciseId: 'e1', source })
  return (
    <>
      <button type="button" onClick={() => setVersion((v) => v + 1)}>
        weiterschreiben
      </button>
      <HelpSection help={help} />
    </>
  )
}

const aiHint = (over = {}) => ({
  status: 'hint' as const,
  targetStep: 2,
  revealIndex: 3,
  onReferencePath: true,
  lastStep: { verdict: 'incorrect' as const, comment: 'Vorzeichen bei $-4$', box: null },
  hint: 'Was passiert mit dem Vorzeichen?',
  ...over,
})

const region = () => screen.getByRole('region', { name: 'Hilfe' })
const button = (name: string | RegExp) => within(region()).getByRole('button', { name })

beforeEach(() => {
  vi.mocked(fetchHint).mockReset()
  vi.mocked(requestStepHint).mockReset()
  vi.mocked(revealSolutionStep).mockReset()
})

describe('HelpSection', () => {
  it('shows the AI hint with the state of the last step and offers that step', async () => {
    vi.mocked(requestStepHint).mockResolvedValueOnce(aiHint())
    vi.mocked(revealSolutionStep).mockResolvedValueOnce({
      index: 3,
      steps: [{ note: 'Erst sortieren' }, { math: '3x = 15', op: ':3' }],
      last: false,
    })
    render(<Harness />)
    fireEvent.click(button('Wo hänge ich?'))
    expect(screen.getByRole('status')).toHaveTextContent('Ich schaue mir deine Rechnung an')

    const entry = await screen.findByText('Hinweis zu Schritt 2')
    const item = entry.closest('li')!
    expect(item).toHaveTextContent('Nicht richtig') // status with text, not colour only
    expect(item).toHaveTextContent('Schau dir deinen letzten Schritt noch mal an')
    expect(item).toHaveTextContent('Was passiert mit dem Vorzeichen?')
    expect(screen.getByText(/von einer KI/)).toBeInTheDocument()

    // unchanged drawing: no new request
    expect(button('Schreib erst weiter')).toBeDisabled()

    fireEvent.click(button('Schritt 2 anzeigen'))
    expect(await screen.findByText('Schritt 2 der Musterlösung')).toBeInTheDocument()
    expect(revealSolutionStep).toHaveBeenCalledWith('e1', 3, undefined)
    expect(screen.getByText('Erst sortieren')).toBeInTheDocument()
    // then the steps go on in order
    expect(button('Schritt 3 anzeigen')).toBeEnabled()
  })

  it('sends the previous AI hints again after writing on', async () => {
    vi.mocked(requestStepHint)
      .mockResolvedValueOnce(aiHint({ hint: 'Erster Tipp' }))
      .mockResolvedValueOnce(aiHint({ hint: 'Zweiter Tipp', targetStep: 3, revealIndex: 4 }))
    render(<Harness />)
    fireEvent.click(button('Wo hänge ich?'))
    await screen.findByText('Erster Tipp')
    fireEvent.click(screen.getByRole('button', { name: 'weiterschreiben' }))
    fireEvent.click(button('Wo hänge ich?'))
    await screen.findByText('Zweiter Tipp')
    expect(vi.mocked(requestStepHint).mock.calls[1]?.[0].previousHints).toEqual(['Erster Tipp'])
    expect(button('Schritt 3 anzeigen')).toBeInTheDocument()
  })

  it('falls back to static hints when the AI fails or has nothing', async () => {
    vi.mocked(requestStepHint).mockRejectedValueOnce(
      new Error('Für heute ist die Hilfe aufgebraucht.'),
    )
    vi.mocked(fetchHint)
      .mockResolvedValueOnce('Schreib die Gleichung ab.')
      .mockResolvedValueOnce(null)
    render(<Harness />)
    fireEvent.click(button('Wo hänge ich?'))
    expect(await screen.findByText(/Hilfe aufgebraucht/)).toBeInTheDocument()
    expect(within(region()).queryByRole('button', { name: 'Wo hänge ich?' })).toBeNull()

    fireEvent.click(button('Hinweis'))
    expect(await screen.findByText('Hinweis 1')).toBeInTheDocument()
    expect(fetchHint).toHaveBeenCalledWith('e1', 0, undefined)
    fireEvent.click(button('Noch ein Hinweis'))
    expect(await screen.findByText('Keine weiteren Hinweise')).toBeInTheDocument()
    // revealing in order still works
    expect(button('Schritt 1 anzeigen')).toBeEnabled()
  })

  it('treats "no_work" like a failure and "unreadable" as write-on', async () => {
    vi.mocked(requestStepHint).mockResolvedValueOnce({ status: 'unreadable', reason: 'illegible' })
    render(<Harness />)
    fireEvent.click(button('Wo hänge ich?'))
    expect(await screen.findByText(/nicht sicher lesen/)).toBeInTheDocument()
    expect(button('Schreib erst weiter')).toBeDisabled()

    vi.mocked(requestStepHint).mockResolvedValueOnce({ status: 'no_work' })
    fireEvent.click(screen.getByRole('button', { name: 'weiterschreiben' }))
    fireEvent.click(button('Wo hänge ich?'))
    expect(await screen.findByText(/keinen passenden Tipp/)).toBeInTheDocument()
    expect(button('Hinweis')).toBeEnabled()
  })

  it('without a drawing: static hint first, then the steps in order up to the result', async () => {
    vi.mocked(fetchHint).mockResolvedValueOnce('Was ist gesucht?')
    vi.mocked(revealSolutionStep)
      .mockResolvedValueOnce({ index: 1, steps: [{ math: 'x + 1 = 3' }], last: false })
      .mockResolvedValueOnce({
        index: 2,
        steps: [{ math: 'x = 2' }],
        last: true,
        result: '$x = 2$',
      })
    render(<Harness initialInk={false} />)
    expect(within(region()).queryByRole('button', { name: /Schritt/ })).toBeNull()
    fireEvent.click(button('Hinweis'))
    await screen.findByText('Was ist gesucht?')

    fireEvent.click(button('Schritt 1 anzeigen'))
    await screen.findByText('Schritt 1 der Musterlösung')
    expect(revealSolutionStep).toHaveBeenLastCalledWith('e1', 0, undefined)
    fireEvent.click(button('Schritt 2 anzeigen'))
    await screen.findByText('Schritt 2 der Musterlösung')
    expect(revealSolutionStep).toHaveBeenLastCalledWith('e1', 2, undefined)
    expect(screen.getByText('Ergebnis:')).toBeInTheDocument()
    await waitFor(() =>
      expect(within(region()).queryByRole('button', { name: /Schritt \d anzeigen/ })).toBeNull(),
    )
  })
})
