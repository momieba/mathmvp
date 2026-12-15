import { BookOpen, Lightbulb, Pencil, Camera } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router'
import { AppHeader } from '@/components/layout/AppHeader'
import { PageShell } from '@/components/layout/PageShell'
import { DiagramView } from '@/components/math/DiagramView'
import { RichText } from '@/components/math/RichText'
import { GridPaper } from '@/components/paper/GridPaper'
import { MarginNote } from '@/components/paper/MarginNote'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLesson } from '@/features/lessons/api'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { buttonClass } from '@/lib/buttonClass'
import { cn } from '@/lib/utils'
import { scrollToStart, scrollToTop } from '@/lib/scroll'
import { LG_QUERY, useMediaQuery } from '@/lib/useMediaQuery'
import {
  useGradeHandwriting,
  usePracticeExercises,
  usePrerequisites,
  useProgress,
  usePublishedVideos,
  useSubmitAnswer,
  useSubtopic,
  type PracticeExercise,
  type UnreadableReason,
} from './api'
import { HANDWRITING_ENABLED } from './config'
import { HandwritingNotes, ResultNote, Solution, type Result } from './Feedback'
import { marksOf } from './feedbackText'
import { HandwritingCanvas, sheetBarClass, type HandwritingCanvasHandle } from './HandwritingCanvas'
import { HelpSection } from './HelpSection'
import { MultipartExercise } from './MultipartExercise'
import { PhotoInput } from './PhotoInput'
import { useHelp, type HelpSource } from './useHelp'
import { RecommendationNote } from './RecommendationNote'
import { recommend, wrongStreak, type Recommendation } from './recommendations'
import { ScoreBar } from './ScoreBar'
import { selectExercise, promotionBonus } from './selectExercise'
import { useSkillModel } from '@/features/skills/api'
import { ADAPTIVE_SELECTION_ENABLED } from '@/features/skills/config'

const isHandwritten = (e: Pick<PracticeExercise, 'type'>) =>
  e.type === 'numeric' || e.type === 'handwritten'

const difficultyLabels = {
  leicht: 'leicht',
  mittel: 'mittel',
  schwer: 'schwer',
  sehr_schwer: 'sehr schwer',
} as const

export function PracticePage() {
  const { slug = '' } = useParams()
  // Fresh state per subtopic (recommendations link from one practice page to another).
  return <PracticeView key={slug} slug={slug} />
}

function PracticeView({ slug }: { slug: string }) {
  const subtopic = useSubtopic(slug)
  const exercises = usePracticeExercises(subtopic.data?.id)
  const progress = useProgress()
  const [round, setRound] = useState(0)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [results, setResults] = useState<boolean[]>([]) // this session, oldest first
  const [dismissed, setDismissed] = useState(false)
  const skillModel = useSkillModel(ADAPTIVE_SELECTION_ENABLED)
  const [boosted, setBoosted] = useState<boolean[]>([]) // promotion bonus of the picks, newest first
  const lesson = useLesson(slug)
  const [searchParams] = useSearchParams()

  const subtopicId = subtopic.data?.id
  const mine = subtopicId ? progress.data?.get(subtopicId) : undefined
  const score = mine?.score ?? 0

  const prerequisites = usePrerequisites(subtopicId ? [subtopicId] : [])
  const prereqList = (subtopicId && prerequisites.data?.get(subtopicId)) || []
  const videos = usePublishedVideos(subtopicId ? [subtopicId, ...prereqList.map((p) => p.id)] : [])
  const recommendation =
    subtopicId && !dismissed && progress.data
      ? recommend({
          subtopicId,
          progress: progress.data,
          prerequisites: prereqList,
          videos: videos.data,
          sessionWrongStreak: wrongStreak(results),
        })
      : null

  const pick = (exclude: string | null) =>
    exercises.data
      ? selectExercise(exercises.data, {
          score,
          recentIds: [...(exclude ? [exclude] : []), ...(mine?.recentExerciseIds ?? [])],
          adaptive:
            ADAPTIVE_SELECTION_ENABLED && skillModel.data && subtopicId
              ? { model: skillModel.data, subtopicId, recentBoosted: boosted }
              : undefined,
        })
      : null

  // Remembers whether a pick trained a shaky skill (mix rule of the adaptive selection).
  const noteBoost = (picked: { skills?: { skillId: string; weight: number }[] } | null) => {
    if (ADAPTIVE_SELECTION_ENABLED && picked && skillModel.data)
      setBoosted((b) => [promotionBonus(picked, skillModel.data) > 0, ...b].slice(0, 3))
  }

  // The current exercise stays fixed until "Nächste Aufgabe" (progress refetches must not swap it).
  const current =
    exercises.data?.find((e) => e.id === pickedId) ?? (pickedId === null ? pick(null) : null)
  if (current && pickedId === null) {
    setPickedId(current.id)
    noteBoost(current)
  }

  function next() {
    const picked = pick(current?.id ?? null)
    noteBoost(picked)
    setPickedId(picked?.id ?? null)
    setRound((r) => r + 1)
  }

  // First visit (no attempts yet) and a lesson exists: start with the lesson. Only a
  // recommendation – "Jetzt üben" there links with ?direkt=1 and skips this.
  const skipLesson = searchParams.has('direkt')
  const firstVisit = !!progress.data && (mine?.attemptCount ?? 0) === 0
  if (!skipLesson && firstVisit && lesson.data) {
    return <Navigate to={`/app/lernen/${slug}`} replace />
  }
  // Do not flash the first exercise before we know whether the lesson comes first.
  const deciding = !skipLesson && (lesson.isPending || progress.isPending)

  // Handwriting needs a big sheet (tablets): wide page, task text keeps its reading measure.
  const width = current && HANDWRITING_ENABLED && isHandwritten(current) ? 'wide' : 'reading'
  const topic = subtopic.data?.topics
  return (
    <PageShell
      width={width}
      header={
        <AppHeader
          width={width}
          back={
            topic
              ? { to: `/app/thema/${topic.slug}`, label: topic.title }
              : { to: '/app', label: 'Meine Themen' }
          }
        />
      }
    >
      {subtopic.isPending ? (
        <p role="status" className="text-muted-foreground">
          Die Aufgaben werden geladen …
        </p>
      ) : !subtopic.data ? (
        <div role="alert">
          <h1 className="text-h2">Diesen Abschnitt gibt es nicht.</h1>
          <p className="text-muted-foreground mt-2">
            Geh zurück zu deinen Themen und wähl einen Abschnitt aus.
          </p>
          <Link to="/app" className={buttonClass({ variant: 'outline' }, 'mt-4')}>
            Zu meinen Themen
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <section>
            <h1 className="text-title">{subtopic.data.title}</h1>
            <ScoreBar score={score} attemptCount={mine?.attemptCount ?? 0} className="mt-3" />
            {lesson.data && (
              <Link
                to={`/app/lernen/${slug}`}
                className={buttonClass({ variant: 'outline' }, 'mt-3')}
              >
                <BookOpen aria-hidden="true" />
                Erklärung ansehen
              </Link>
            )}
          </section>

          {exercises.isPending || deciding ? (
            <p role="status" className="text-muted-foreground">
              Die Aufgaben werden geladen …
            </p>
          ) : !current ? (
            <p className="text-prose border-y py-6">
              Für diesen Abschnitt gibt es noch keine Aufgaben. Üb in der Zwischenzeit ein anderes
              Thema.
            </p>
          ) : current.type === 'multipart' ? (
            <MultipartExercise
              key={`${current.id}-${round}`}
              exercise={current}
              onNext={next}
              arrivedByNext={round > 0}
              onResult={(correct) => setResults((r) => [...r, correct])}
              recommendation={recommendation}
              onDismissRecommendation={() => setDismissed(true)}
            />
          ) : (
            <ExerciseCard
              key={`${current.id}-${round}`}
              exercise={current}
              onNext={next}
              arrivedByNext={round > 0}
              onResult={(correct) => setResults((r) => [...r, correct])}
              recommendation={recommendation}
              onDismissRecommendation={() => setDismissed(true)}
            />
          )}
        </div>
      )}
    </PageShell>
  )
}

function ExerciseCard({
  exercise,
  onNext,
  arrivedByNext,
  onResult,
  recommendation,
  onDismissRecommendation,
}: {
  exercise: PracticeExercise
  onNext: () => void
  /** Mounted by "Nächste Aufgabe": start at the top of the page, focus on the task heading. */
  arrivedByNext: boolean
  onResult: (correct: boolean) => void
  /** Shown below the result when the subtopic is shaky. */
  recommendation: Recommendation | null
  onDismissRecommendation: () => void
}) {
  const submit = useSubmitAnswer()
  const grade = useGradeHandwriting()
  const canvasRef = useRef<HandwritingCanvasHandle>(null)
  const [hasInk, setHasInk] = useState(false)
  const [mode, setMode] = useState<'drawing' | 'photo'>('drawing')
  const [photo, setPhoto] = useState<string | null>(null)
  const [photoKey, setPhotoKey] = useState(0) // remounts PhotoInput to drop a rejected photo
  const [value, setValue] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const [inkVersion, setInkVersion] = useState(0) // bumps on every change of the drawing
  const handwriting = HANDWRITING_ENABLED && isHandwritten(exercise)
  const choice = !handwriting && exercise.type === 'multiple_choice'
  const graded = grade.data?.status === 'graded' ? grade.data : undefined
  const unreadable = grade.data?.status === 'unreadable' ? grade.data : undefined
  const result: Result | undefined = submit.data ?? graded
  const pending = submit.isPending || grade.isPending
  const multi = exercise.presentation.multi === true
  const marginBeside = useMediaQuery(LG_QUERY) // correction margin sits beside the sheet
  const headingRef = useRef<HTMLHeadingElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const helpRef = useRef<HTMLElement>(null)

  // Help below the task: the AI looks at the drawing/photo; without one only static hints.
  const helpSource: HelpSource =
    !handwriting || result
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
  const help = useHelp({ exerciseId: exercise.id, source: helpSource })

  // New exercise via "Nächste Aufgabe": back to the top, keyboard/screen reader users follow.
  useEffect(() => {
    if (!arrivedByNext) return
    scrollToTop()
    headingRef.current?.focus({ preventScroll: true })
  }, [arrivedByNext])

  // Handwriting result: show the start of the own solution; the model solution follows right below
  // (the sheet shrinks to the written height in the result state).
  const gotResult = !!result
  useEffect(() => {
    if (handwriting && gotResult) scrollToStart(sheetRef.current)
  }, [handwriting, gotResult])

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (result) return onNext()
    if (pending) return
    if (handwriting) {
      const image = mode === 'photo' ? photo : canvasRef.current?.toImage()
      if (image) {
        grade.mutate(
          { exerciseId: exercise.id, image, kind: mode },
          {
            onSuccess: (r) => {
              if (r.status === 'graded') onResult(r.correct)
              // The same photo would only be rejected again (and burn the rate limit): ask for a new one.
              if (r.status === 'unreadable' && mode === 'photo') {
                setPhoto(null)
                setPhotoKey((k) => k + 1)
              }
            },
          },
        )
      }
      return
    }
    submit.mutate(
      {
        exerciseId: exercise.id,
        answer: exercise.type === 'numeric' ? { value } : { selected },
      },
      { onSuccess: (r) => onResult(r.correct) },
    )
  }

  const canSubmit = handwriting
    ? mode === 'photo'
      ? photo !== null
      : hasInk
    : exercise.type === 'numeric'
      ? value.trim() !== ''
      : selected.length > 0
  const submitLabel: ReactNode = result ? (
    'Nächste Aufgabe'
  ) : handwriting ? (
    grade.isPending ? (
      'Korrigiere …'
    ) : (
      <>
        <span className="max-md:sr-only">Lösung</span> abgeben
      </>
    )
  ) : (
    'Prüfen'
  )
  const submitDisabled = (!result && !canSubmit) || pending

  // Handwriting: the submit button stays within reach next to the sticky tool bar instead of at the
  // end of the long sheet – in the correction margin (lg), else in the tool bar / a bar of its own.
  const inToolbar = handwriting && !marginBeside && mode === 'drawing' && !result
  const ownBar = handwriting && !marginBeside && !inToolbar
  const submitButton = (className?: string) => (
    <Button
      type="submit"
      className={cn('px-6', handwriting && 'max-md:px-2', className)}
      disabled={submitDisabled}
    >
      {submitLabel}
    </Button>
  )

  // Compact help button next to the submit button: asks for help and brings the help into view.
  const helpButton = (className?: string) => (
    <Button
      type="button"
      variant="outline"
      aria-label="Hilfe: Wo hänge ich?"
      disabled={pending || help.busy !== null}
      onClick={() => {
        scrollToStart(helpRef.current)
        void help.ask()
      }}
      className={cn('min-h-11 gap-1.5 max-md:min-w-11 max-md:px-2', className)}
    >
      <Lightbulb aria-hidden="true" />
      <span className="max-md:sr-only">Hilfe</span>
    </Button>
  )
  const showHelpInBar = handwriting && !result
  const barActions = (submitClass?: string) => (
    <div className="flex shrink-0 items-center gap-1">
      {showHelpInBar && helpButton()}
      {submitButton(submitClass)}
    </div>
  )

  // Task text; for handwriting it is the top of the sheet, so it sits tight on the squared paper.
  const taskBlock = (
    <section aria-labelledby="task-heading" className={cn(handwriting && 'px-4 py-3')}>
      <h2
        id="task-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-fine text-muted-foreground font-sans font-normal outline-none"
      >
        Aufgabe, {difficultyLabels[exercise.difficulty]}
      </h2>
      <div className="text-prose measure mt-1">
        <RichText text={exercise.prompt} />
      </div>
      {exercise.diagram && <DiagramView diagram={exercise.diagram} />}
      {handwriting && !result && exercise.presentation.unit && (
        <p className="text-fine text-muted-foreground mt-2">
          Schreib dein Ergebnis zum Schluss mit der Einheit {exercise.presentation.unit} auf.
        </p>
      )}
      {!result && <HelpSection ref={helpRef} help={help} disabled={pending} />}
    </section>
  )

  return (
    <form onSubmit={onSubmit} className={cn('flex flex-col gap-6', handwriting && 'max-md:pb-32')}>
      {/* Aufgabe: bei Handschrift oben auf dem Blatt (s. u.), sonst frei über der Antwort */}
      {!handwriting && taskBlock}

      {/* Auswahlaufgabe: nichts zu schreiben, darum kein Blatt. Rechenaufgaben löst du auf dem Blatt mit Rand. */}
      {choice ? (
        <section aria-label="Antwortbereich" className="flex flex-col gap-4">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">Antwortmöglichkeiten</legend>
            {(exercise.presentation.options ?? []).map((option, i) => {
              const isSelected = selected.includes(i)
              const isCorrect = result?.answer.correct?.includes(i)
              return (
                <label
                  key={i}
                  className={cn(
                    'bg-background flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border-2 p-3',
                    isSelected && !result && 'border-primary',
                    result && isCorrect && 'border-correct',
                    result && isSelected && !isCorrect && 'border-wrong',
                  )}
                >
                  <input
                    type={multi ? 'checkbox' : 'radio'}
                    name="option"
                    className="accent-primary size-5 shrink-0"
                    checked={isSelected}
                    disabled={!!result}
                    onChange={() =>
                      setSelected((s) =>
                        multi ? (isSelected ? s.filter((x) => x !== i) : [...s, i]) : [i],
                      )
                    }
                  />
                  <RichText text={option} />
                  {result && isCorrect && (
                    <span className="text-correct text-fine ml-auto">richtig</span>
                  )}
                  {result && isSelected && !isCorrect && (
                    <span className="text-wrong text-fine ml-auto">deine Wahl</span>
                  )}
                </label>
              )
            })}
          </fieldset>
          <div role="status" className="empty:hidden">
            {submit.data ? <ResultNote result={submit.data} /> : null}
          </div>
        </section>
      ) : (
        <div ref={sheetRef}>
          <GridPaper
            as="section"
            raised
            aria-label="Antwortbereich"
            margin={
              <>
                <div
                  role="status"
                  className={cn(handwriting && 'lg:sticky lg:top-4 lg:px-4 lg:py-3')}
                >
                  {grade.isPending ? (
                    <PendingNote />
                  ) : unreadable ? (
                    <UnreadableNote reason={unreadable.reason} photo={mode === 'photo'} />
                  ) : graded ? (
                    <HandwritingNotes result={graded} />
                  ) : submit.data ? (
                    <ResultNote result={submit.data} />
                  ) : null}
                </div>
                {handwriting && marginBeside && (
                  <div className="bg-background sticky bottom-0 z-10 mt-auto border-t-2">
                    <div className="flex items-center gap-2 p-2">
                      {showHelpInBar && helpButton('shrink-0')}
                      {submitButton('flex-1')}
                    </div>
                  </div>
                )}
              </>
            }
            marginAt={handwriting ? 'lg' : 'md'}
            marginClassName={
              handwriting
                ? 'max-lg:has-[[role=status]:empty]:hidden lg:flex lg:flex-col lg:p-0'
                : 'max-md:has-[[role=status]:empty]:hidden'
            }
            contentClassName={handwriting ? 'p-0' : 'py-4'}
          >
            {handwriting ? (
              <>
                <Tabs
                  value={mode}
                  onValueChange={(v) => {
                    setMode(v === 'photo' ? 'photo' : 'drawing')
                    if (grade.data?.status === 'unreadable' || grade.error) grade.reset()
                  }}
                  className="gap-0"
                >
                  <div className="bg-background/60 border-b p-2">
                    <TabsList aria-label="Wie gibst du deine Lösung ab?" className="h-auto">
                      <TabsTrigger
                        value="drawing"
                        className="min-h-11 px-4"
                        disabled={pending || !!graded}
                      >
                        <Pencil aria-hidden="true" />
                        Zeichnen
                      </TabsTrigger>
                      <TabsTrigger
                        value="photo"
                        className="min-h-11 px-4"
                        disabled={pending || !!graded}
                      >
                        <Camera aria-hidden="true" />
                        Foto
                      </TabsTrigger>
                    </TabsList>
                  </div>
                  {taskBlock}
                  {/* Both panels stay mounted so the drawing survives switching to the photo and back. */}
                  <TabsContent value="drawing" keepMounted className="text-base">
                    <HandwritingCanvas
                      ref={canvasRef}
                      disabled={grade.isPending}
                      readOnly={!!graded}
                      marks={graded && mode === 'drawing' ? marksOf(graded.steps) : undefined}
                      action={inToolbar ? barActions('shrink-0') : undefined}
                      onChange={(ink) => {
                        setHasInk(ink)
                        setInkVersion((v) => v + 1)
                        if (grade.data?.status === 'unreadable' || grade.error) grade.reset()
                      }}
                    />
                  </TabsContent>
                  <TabsContent value="photo" keepMounted className="text-base">
                    <PhotoInput
                      key={photoKey}
                      disabled={pending || !!graded}
                      marks={graded && mode === 'photo' ? marksOf(graded.steps) : undefined}
                      onChange={(image) => {
                        setPhoto(image)
                        if (grade.data?.status === 'unreadable' || grade.error) grade.reset()
                      }}
                    />
                  </TabsContent>
                </Tabs>
                {ownBar && (
                  <div
                    role="group"
                    aria-label="Abgeben"
                    className={cn(sheetBarClass, 'justify-end')}
                  >
                    {barActions()}
                  </div>
                )}
              </>
            ) : exercise.type === 'numeric' ? (
              <div className="flex items-center gap-3">
                <Input
                  aria-label="Deine Antwort"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Deine Antwort"
                  className="bg-background disabled:bg-background dark:bg-background dark:disabled:bg-background max-w-48 disabled:opacity-100"
                  value={value}
                  disabled={!!result}
                  onChange={(e) => setValue(e.target.value)}
                />
                {exercise.presentation.unit && (
                  <span className="text-muted-foreground">{exercise.presentation.unit}</span>
                )}
              </div>
            ) : null}
          </GridPaper>
        </div>
      )}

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

      {/* Musterlösung: zweites Blatt */}
      {result && <Solution result={result} />}

      {result && recommendation && (
        <RecommendationNote recommendation={recommendation} onDismiss={onDismissRecommendation} />
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!handwriting && submitButton()}
        {result && (
          <Link to="/app" className={buttonClass({ variant: 'ghost' })}>
            Zurück zu meinen Themen
          </Link>
        )}
      </div>
    </form>
  )
}

/** Progress text while grading; says so when it takes longer than a few seconds. Mounted only while pending. */
function PendingNote({ afterMs = 8000 }: { afterMs?: number }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), afterMs)
    return () => clearTimeout(id)
  }, [afterMs])
  return (
    <p className="casual text-ui text-muted-foreground">
      {slow ? 'Dauert noch einen Moment …' : 'Deine Lösung wird gelesen …'}
    </p>
  )
}

const unreadableTips: Record<UnreadableReason, string> = {
  empty: 'Auf dem Blatt steht noch nichts, das ich lesen kann.',
  illegible: 'Schreib deutlicher, mit etwas mehr Abstand zwischen den Zeilen.',
  off_topic: 'Das sieht nicht nach einer Lösung zu dieser Aufgabe aus.',
  photo_quality: 'Mach das Foto bei gutem Licht, gerade und scharf.',
}

const photoTips: Record<UnreadableReason, string> = {
  empty: 'Auf dem Foto sehe ich noch keinen Rechenweg.',
  illegible: 'Schreib deutlicher oder fotografier näher ran, sodass die Schrift das Bild füllt.',
  off_topic: 'Das sieht nicht nach einer Lösung zu dieser Aufgabe aus.',
  photo_quality:
    'Mach das Foto bei gutem Licht, halte die Kamera gerade über das Blatt und warte, bis das Bild scharf ist.',
}

function UnreadableNote({ reason, photo }: { reason: UnreadableReason; photo: boolean }) {
  return (
    <MarginNote status="unreadable">
      {photo
        ? 'Nicht lesbar – mach ein neues Foto und gib nochmal ab.'
        : 'Nicht lesbar – schreib etwas größer und gib nochmal ab.'}
      <span className="text-fine text-muted-foreground block font-sans font-normal">
        {(photo ? photoTips : unreadableTips)[reason]} Das zählt nicht als Versuch.
      </span>
    </MarginNote>
  )
}
