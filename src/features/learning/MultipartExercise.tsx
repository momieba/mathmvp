import { Camera, Check, Eye, Lightbulb, Lock, Pencil, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { DiagramView } from '@/components/math/DiagramView'
import { RichText } from '@/components/math/RichText'
import { GridPaper } from '@/components/paper/GridPaper'
import { MarginNote } from '@/components/paper/MarginNote'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { partLabel } from '@/features/exercises/schema'
import { buttonClass } from '@/lib/buttonClass'
import { scrollToStart, scrollToTop } from '@/lib/scroll'
import { cn } from '@/lib/utils'
import {
  useGradeHandwriting,
  useSubmitPart,
  type PartPresentation,
  type PracticeExercise,
  type SubmitResult,
} from './api'
import { HANDWRITING_ENABLED } from './config'
import { HandwritingNotes, ResultNote, Solution, type Graded } from './Feedback'
import { HandwritingCanvas, sheetBarClass, type HandwritingCanvasHandle } from './HandwritingCanvas'
import { PendingNote, UnreadableNote } from './HandwritingStatus'
import { PhotoInput } from './PhotoInput'
import { correctAnswerText } from './feedbackText'
import { HelpSection } from './HelpSection'
import { RecommendationNote } from './RecommendationNote'
import type { Recommendation } from './recommendations'
import { useHelp, type HelpSource } from './useHelp'

const difficultyLabels = {
  leicht: 'leicht',
  mittel: 'mittel',
  schwer: 'schwer',
  sehr_schwer: 'sehr schwer',
} as const

type PartResult = SubmitResult & {
  skipped: boolean
  /** Handwriting: the step-by-step correction of this part. */
  graded?: Graded
}
type PartState = 'correct' | 'wrong' | 'skipped' | 'active' | 'locked'

const stateConfig = {
  correct: { icon: Check, label: 'Richtig', className: 'text-correct' },
  wrong: { icon: X, label: 'Nicht richtig', className: 'text-wrong' },
  skipped: { icon: Eye, label: 'Lösung angesehen', className: 'text-muted-foreground' },
  active: { icon: Pencil, label: 'Jetzt dran', className: 'text-primary' },
  locked: { icon: Lock, label: 'Noch gesperrt', className: 'text-muted-foreground' },
} as const satisfies Record<PartState, unknown>

/** Status of a part: icon + text, never colour alone. */
function PartStatus({ state }: { state: PartState }) {
  const { icon: Icon, label, className } = stateConfig[state]
  return (
    <span className={cn('text-fine inline-flex items-center gap-1.5 font-medium', className)}>
      <Icon aria-hidden="true" className="size-4" strokeWidth={3} />
      {label}
    </span>
  )
}

const pointsText = (n: number) => (n === 1 ? '1 Punkt' : `${n} Punkte`)
const labelText = (i: number) => `${partLabel(i)})`

/**
 * Exercise with sub-tasks in practice (spec docs/specs/2026-12-15-teilaufgaben.md, stage 3): the
 * stem stays on top, the parts a), b), … below. One part at a time: after answering it the student
 * sees right/wrong and the model solution of that part, then the next part opens. Later parts are
 * visible but locked. All parts of this go share a run id (one entry in the score). Help and
 * "Lösung zeigen" (= not solved) per part. Handwritten parts follow in stage 4.
 */
export function MultipartExercise({
  exercise,
  onNext,
  arrivedByNext,
  onResult,
  recommendation,
  onDismissRecommendation,
}: {
  exercise: PracticeExercise
  onNext: () => void
  arrivedByNext: boolean
  /** Called once when every part is answered (solved = at least half of the points). */
  onResult: (correct: boolean) => void
  recommendation: Recommendation | null
  onDismissRecommendation: () => void
}) {
  const parts = exercise.presentation.parts ?? []
  const [runId] = useState(() => crypto.randomUUID())
  const [active, setActive] = useState(0)
  const [results, setResults] = useState<(PartResult | undefined)[]>([])
  const headingRef = useRef<HTMLHeadingElement>(null)
  const partRefs = useRef<(HTMLHeadingElement | null)[]>([])

  useEffect(() => {
    if (!arrivedByNext) return
    scrollToTop()
    headingRef.current?.focus({ preventScroll: true })
  }, [arrivedByNext])

  const total = parts.reduce((sum, p) => sum + p.points, 0)
  const got = parts.reduce((sum, p, i) => sum + (results[i]?.correct ? p.points : 0), 0)
  const done = parts.length > 0 && parts.every((_, i) => results[i])

  function answered(i: number, result: PartResult) {
    const next = [...results]
    next[i] = result
    setResults(next)
    if (parts.every((_, k) => next[k])) {
      const points = parts.reduce((sum, p, k) => sum + (next[k]?.correct ? p.points : 0), 0)
      onResult(total > 0 && points / total >= 0.5)
    }
  }

  function goOn() {
    const next = active + 1
    setActive(next)
    // the next part's heading after it has rendered as active
    requestAnimationFrame(() => {
      const el = partRefs.current[next]
      el?.scrollIntoView?.({ block: 'start' })
      el?.focus({ preventScroll: true })
    })
  }

  const stateOf = (i: number): PartState => {
    const r = results[i]
    if (r) return r.skipped ? 'skipped' : r.correct ? 'correct' : 'wrong'
    return i === active ? 'active' : 'locked'
  }

  // Phones: the sheet's tool bar is fixed to the bottom of the screen – keep room for it.
  const writes = HANDWRITING_ENABLED && parts.some((p) => p.type !== 'multiple_choice')
  return (
    <div className={cn('flex flex-col gap-6', writes && 'max-md:pb-32')}>
      <section aria-labelledby="task-heading">
        <h2
          id="task-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-fine text-muted-foreground font-sans font-normal outline-none"
        >
          Aufgabe mit {parts.length} Teilaufgaben, {difficultyLabels[exercise.difficulty]}
        </h2>
        <div className="text-prose measure mt-1">
          <RichText text={exercise.prompt} />
        </div>
        {exercise.diagram && <DiagramView diagram={exercise.diagram} />}
      </section>

      <ol className="flex flex-col gap-4" aria-label="Teilaufgaben">
        {parts.map((part, i) => {
          const state = stateOf(i)
          const result = results[i]
          return (
            <li
              key={i}
              className={cn(
                'border-l-4 pl-4',
                state === 'active' ? 'border-primary' : 'border-border',
                state === 'locked' && 'opacity-70',
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3
                  ref={(el) => {
                    partRefs.current[i] = el
                  }}
                  tabIndex={-1}
                  className="text-h3 scroll-mt-4 outline-none"
                >
                  {labelText(i)}{' '}
                  <span className="text-fine text-muted-foreground font-sans font-normal">
                    {pointsText(part.points)}
                  </span>
                </h3>
                <PartStatus state={state} />
              </div>
              <div className="text-prose measure mt-1">
                <RichText text={part.prompt} />
              </div>
              {part.diagram && <DiagramView diagram={part.diagram} />}
              {part.dependsOn?.length ? (
                <p className="text-fine text-muted-foreground mt-1">
                  Nutzt das Ergebnis aus {part.dependsOn.map(labelText).join(', ')} – rechne mit dem
                  richtigen Wert weiter.
                </p>
              ) : null}

              {state === 'active' && (
                <PartForm
                  key={`${runId}-${i}`}
                  exerciseId={exercise.id}
                  part={part}
                  index={i}
                  runId={runId}
                  onAnswered={(r) => answered(i, r)}
                />
              )}

              {result && i === active && (
                <div className="mt-3 flex flex-col gap-3">
                  <div role="status">
                    {result.graded ? (
                      <HandwritingNotes result={result.graded} showWork />
                    ) : (
                      <PartResultNote result={result} />
                    )}
                  </div>
                  <Solution
                    result={result}
                    title={`Musterlösung ${labelText(i)}`}
                    headingLevel={3}
                  />
                  {i < parts.length - 1 && (
                    <Button type="button" className="self-start px-6" onClick={goOn}>
                      Weiter zu {labelText(i + 1)}
                    </Button>
                  )}
                </div>
              )}
              {result && i !== active && (
                <details className="mt-2">
                  <summary className="flex min-h-11 cursor-pointer items-center">
                    Musterlösung {labelText(i)} ansehen
                  </summary>
                  <Solution
                    result={result}
                    title={`Musterlösung ${labelText(i)}`}
                    headingLevel={3}
                  />
                </details>
              )}
            </li>
          )
        })}
      </ol>

      {done && (
        <section aria-label="Ergebnis" className="flex flex-col gap-4">
          <MarginNote status={got === total ? 'correct' : got > 0 ? 'missing' : 'wrong'} animate>
            {got === total ? 'Alles richtig! ' : 'Geschafft. '}
            {got} von {total} {total === 1 ? 'Punkt' : 'Punkten'}.
          </MarginNote>
          {recommendation && (
            <RecommendationNote
              recommendation={recommendation}
              onDismiss={onDismissRecommendation}
            />
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" className="px-6" onClick={onNext}>
              Nächste Aufgabe
            </Button>
            <Link to="/app" className={buttonClass({ variant: 'ghost' })}>
              Zurück zu meinen Themen
            </Link>
          </div>
        </section>
      )}
    </div>
  )
}

function PartResultNote({ result }: { result: PartResult }) {
  if (!result.skipped) return <ResultNote result={result} />
  const correctText = correctAnswerText(result.answer)
  return (
    <MarginNote status="missing" animate>
      Lösung angesehen – zählt als nicht gelöst.
      {correctText && (
        <>
          {' '}
          Richtig ist: <RichText text={correctText} />
        </>
      )}
    </MarginNote>
  )
}

/** Answer input of the active part (typed, multiple choice or handwriting), its help and "Lösung zeigen". */
function PartForm({
  exerciseId,
  part,
  index,
  runId,
  onAnswered,
}: {
  exerciseId: string
  part: PartPresentation
  index: number
  runId: string
  onAnswered: (result: PartResult) => void
}) {
  const submit = useSubmitPart()
  const grade = useGradeHandwriting()
  const [value, setValue] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  // Like single exercises: numbers and written answers by hand while the flag is on.
  const handwriting = HANDWRITING_ENABLED && part.type !== 'multiple_choice'
  const canvasRef = useRef<HandwritingCanvasHandle>(null)
  const helpRef = useRef<HTMLElement>(null)
  const [mode, setMode] = useState<'drawing' | 'photo'>('drawing')
  const [hasInk, setHasInk] = useState(false)
  const [inkVersion, setInkVersion] = useState(0)
  const [photo, setPhoto] = useState<string | null>(null)
  const [photoKey, setPhotoKey] = useState(0) // remounts PhotoInput to drop a rejected photo
  const pending = submit.isPending || grade.isPending
  const unreadable = grade.data?.status === 'unreadable' ? grade.data : undefined
  const label = labelText(index)

  const helpSource: HelpSource = !handwriting
    ? null
    : mode === 'photo'
      ? photo
        ? { kind: 'photo', version: photo, getImage: () => photo }
        : null
      : hasInk
        ? {
            kind: 'drawing',
            version: inkVersion,
            getImage: () => canvasRef.current?.toImage() ?? null,
          }
        : null
  const help = useHelp({ exerciseId, partIndex: index, source: helpSource })

  function send(answer: { value?: string; selected?: number[]; skipped?: boolean }) {
    if (pending) return
    submit.mutate(
      { exerciseId, partIndex: index, runId, answer },
      { onSuccess: (r) => onAnswered({ ...r, skipped: answer.skipped === true }) },
    )
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    if (handwriting) {
      const image = mode === 'photo' ? photo : canvasRef.current?.toImage()
      if (!image) return
      grade.mutate(
        { exerciseId, image, kind: mode, part: { index, runId } },
        {
          onSuccess: (r) => {
            if (r.status === 'graded') {
              onAnswered({
                correct: r.correct,
                answer: r.answer,
                solution: r.solution,
                skipped: false,
                graded: r,
              })
            } else if (mode === 'photo') {
              // the same photo would only be rejected again (and burn the rate limit)
              setPhoto(null)
              setPhotoKey((k) => k + 1)
            }
          },
        },
      )
      return
    }
    if (part.type === 'numeric' && value.trim() !== '') send({ value })
    if (part.type === 'multiple_choice' && selected.length > 0) send({ selected })
  }

  const resetGrade = () => {
    if (grade.data?.status === 'unreadable' || grade.error) grade.reset()
  }

  const canSubmit = handwriting
    ? mode === 'photo'
      ? photo !== null
      : hasInk
    : part.type === 'numeric'
      ? value.trim() !== ''
      : part.type === 'multiple_choice'
        ? selected.length > 0
        : false

  const submitButton = (
    <Button type="submit" className="px-6 max-md:px-2" disabled={!canSubmit || pending}>
      {grade.isPending ? (
        'Korrigiere …'
      ) : handwriting ? (
        <>
          <span className="max-md:sr-only">Lösung</span> abgeben
        </>
      ) : (
        'Prüfen'
      )}
    </Button>
  )
  // On the sheet's tool bar: help (scrolls to it) and submit, always within reach.
  const barActions = (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        type="button"
        variant="outline"
        aria-label={`Hilfe zu ${label}: Wo hänge ich?`}
        disabled={pending || help.busy !== null}
        onClick={() => {
          scrollToStart(helpRef.current)
          void help.ask()
        }}
        className="min-h-11 gap-1.5 max-md:min-w-11 max-md:px-2"
      >
        <Lightbulb aria-hidden="true" />
        <span className="max-md:sr-only">Hilfe</span>
      </Button>
      {submitButton}
    </div>
  )

  return (
    <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-3">
      {handwriting && <HelpSection ref={helpRef} help={help} disabled={pending} className="mt-0" />}

      {handwriting ? (
        <>
          <GridPaper
            as="section"
            raised
            aria-label={`Antwortbereich ${label}`}
            contentClassName="p-0"
          >
            <Tabs
              value={mode}
              onValueChange={(v) => {
                setMode(v === 'photo' ? 'photo' : 'drawing')
                resetGrade()
              }}
              className="gap-0"
            >
              <div className="bg-background/60 border-b p-2">
                <TabsList aria-label={`Wie gibst du ${label} ab?`} className="h-auto">
                  <TabsTrigger value="drawing" className="min-h-11 px-4" disabled={pending}>
                    <Pencil aria-hidden="true" />
                    Zeichnen
                  </TabsTrigger>
                  <TabsTrigger value="photo" className="min-h-11 px-4" disabled={pending}>
                    <Camera aria-hidden="true" />
                    Foto
                  </TabsTrigger>
                </TabsList>
              </div>
              {/* Both panels stay mounted so the drawing survives switching to the photo and back. */}
              <TabsContent value="drawing" keepMounted className="text-base">
                <HandwritingCanvas
                  ref={canvasRef}
                  disabled={grade.isPending}
                  action={mode === 'drawing' ? barActions : undefined}
                  onChange={(ink) => {
                    setHasInk(ink)
                    setInkVersion((v) => v + 1)
                    resetGrade()
                  }}
                />
              </TabsContent>
              <TabsContent value="photo" keepMounted className="text-base">
                <PhotoInput
                  key={photoKey}
                  disabled={pending}
                  onChange={(image) => {
                    setPhoto(image)
                    resetGrade()
                  }}
                />
              </TabsContent>
            </Tabs>
            {mode === 'photo' && (
              <div role="group" aria-label="Abgeben" className={cn(sheetBarClass, 'justify-end')}>
                {barActions}
              </div>
            )}
          </GridPaper>
          {part.unit && (
            <p className="text-fine text-muted-foreground">
              Schreib dein Ergebnis zum Schluss mit der Einheit {part.unit} auf.
            </p>
          )}
          <div role="status" className="empty:hidden">
            {grade.isPending ? (
              <PendingNote />
            ) : unreadable ? (
              <UnreadableNote reason={unreadable.reason} photo={mode === 'photo'} />
            ) : null}
          </div>
        </>
      ) : part.type === 'multiple_choice' ? (
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">Antwortmöglichkeiten zu {label}</legend>
          {(part.options ?? []).map((option, i) => {
            const isSelected = selected.includes(i)
            return (
              <label
                key={i}
                className={cn(
                  'bg-background flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border-2 p-3',
                  isSelected && 'border-primary',
                )}
              >
                <input
                  type={part.multi ? 'checkbox' : 'radio'}
                  name={`option-${index}`}
                  className="accent-primary size-5 shrink-0"
                  checked={isSelected}
                  onChange={() =>
                    setSelected((s) =>
                      part.multi ? (isSelected ? s.filter((x) => x !== i) : [...s, i]) : [i],
                    )
                  }
                />
                <RichText text={option} />
              </label>
            )
          })}
        </fieldset>
      ) : part.type === 'numeric' ? (
        <div className="flex items-center gap-3">
          <Input
            aria-label={`Deine Antwort zu ${label}`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Deine Antwort"
            className="bg-background dark:bg-background max-w-48"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          {part.unit && <span className="text-muted-foreground">{part.unit}</span>}
        </div>
      ) : (
        <p className="text-fine text-muted-foreground">
          Diese Teilaufgabe kannst du hier nicht abgeben. Rechne sie auf Papier und vergleiche dann
          mit der Musterlösung.
        </p>
      )}

      {!handwriting && <HelpSection help={help} disabled={pending} className="mt-0" />}

      {submit.error && (
        <p role="alert" className="text-destructive">
          Das hat nicht geklappt: {submit.error.message} Versuch es noch einmal.
        </p>
      )}
      {grade.error && (
        <p role="alert" className="text-destructive">
          {grade.error.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!handwriting && part.type !== 'handwritten' && submitButton}
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          disabled={pending}
          onClick={() => send({ skipped: true })}
        >
          Lösung zeigen
        </Button>
      </div>
    </form>
  )
}
