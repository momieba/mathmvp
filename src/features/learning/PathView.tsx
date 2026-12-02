import { ArrowRight, BookOpen, Check, Circle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { stageLabels } from '@/features/curriculum/labels'
import { practiceDirectPath } from '@/features/lessons/paths'
import { buttonClass } from '@/lib/buttonClass'
import { cn } from '@/lib/utils'
import type { SubtopicSummary } from './api'
import type { LearningPath, StepStatus } from './path'
import { RecommendationNote } from './RecommendationNote'
import type { Recommendation } from './recommendations'
import { ScoreBar } from './ScoreBar'

type Progress = { score: number; attemptCount: number }

const statusConfig = {
  done: { icon: Check, label: 'Sitzt', className: 'text-correct' },
  current: { icon: ArrowRight, label: 'Als Nächstes', className: 'text-primary' },
  open: { icon: Circle, label: 'Noch offen', className: 'text-muted-foreground' },
} as const satisfies Record<StepStatus, unknown>

/** Status as icon plus text – never color alone. */
export function PathStatus({ status }: { status: StepStatus }) {
  const { icon: Icon, label, className } = statusConfig[status]
  return (
    <span className={cn('text-fine inline-flex items-center gap-1.5 font-medium', className)}>
      <Icon aria-hidden="true" className="size-4" strokeWidth={3} />
      {label}
    </span>
  )
}

/** Where a section opens: first time with a lesson → the lesson, otherwise the exercises. */
function entry(slug: string, attemptCount: number, hasLesson: boolean) {
  const lessonFirst = hasLesson && attemptCount === 0
  return {
    lessonFirst,
    to: lessonFirst ? `/app/lernen/${slug}` : `/app/ueben/${slug}`,
  }
}

/** Big "Weiter mit" card at the top of the topic page. */
export function NextCard({
  path,
  progress,
  lessonIds,
  examPath,
}: {
  path: LearningPath<SubtopicSummary>
  progress: ReadonlyMap<string, Progress>
  lessonIds: ReadonlySet<string> | undefined
  examPath: string
}) {
  const { current } = path
  if (!current) {
    if (path.steps.length === 0) return null
    return (
      <section aria-labelledby="next-heading" className="border-primary rounded-lg border-2 p-5">
        <h2 id="next-heading" className="text-h2">
          Alle Abschnitte sitzen
        </h2>
        <p className="text-muted-foreground measure mt-1">
          Zeig, was du kannst: Die Prüfung steht am Ende des Lernpfads bereit.
        </p>
        <Link to={examPath} className={buttonClass({}, 'mt-4')}>
          Zur Prüfung
        </Link>
      </section>
    )
  }
  const s = current.subtopic
  const attempts = progress.get(s.id)?.attemptCount ?? 0
  const hasLesson = !!lessonIds?.has(s.id)
  const { lessonFirst } = entry(s.slug, attempts, hasLesson)
  const repeat: Recommendation | null = current.repeatFirst
    ? { kind: 'prerequisite', subtopic: current.repeatFirst, video: null }
    : null
  return (
    <section aria-labelledby="next-heading" className="border-primary rounded-lg border-2 p-5">
      <h2 id="next-heading" className="text-h2">
        <span className="text-muted-foreground">Weiter mit:</span> {s.title}
      </h2>
      <p className="text-fine text-muted-foreground mt-1">{stageLabels[s.stage]}</p>
      <ScoreBar
        score={progress.get(s.id)?.score ?? 0}
        attemptCount={attempts}
        className="mt-3 max-w-xl"
      />
      {repeat && <RecommendationNote recommendation={repeat} className="mt-4" />}
      <div className="mt-4 flex flex-wrap gap-3">
        {lessonFirst ? (
          <>
            <Link to={`/app/lernen/${s.slug}`} className={buttonClass()}>
              <BookOpen aria-hidden="true" />
              Mit der Erklärung starten
            </Link>
            <Link to={practiceDirectPath(s.slug)} className={buttonClass({ variant: 'outline' })}>
              Gleich üben
            </Link>
          </>
        ) : (
          <>
            <Link to={`/app/ueben/${s.slug}`} className={buttonClass()}>
              {attempts === 0 ? 'Üben starten' : 'Weiter üben'}
            </Link>
            {hasLesson && (
              <Link to={`/app/lernen/${s.slug}`} className={buttonClass({ variant: 'outline' })}>
                <BookOpen aria-hidden="true" />
                Erklärung ansehen
              </Link>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function Marker({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="casual bg-background absolute top-0 left-0 grid size-9 place-items-center rounded-full border-2 text-lg"
    >
      {n}
    </span>
  )
}

const itemClass =
  'relative pb-8 pl-14 last:pb-0 before:absolute before:top-9 before:bottom-0 before:left-[18px] before:w-0.5 before:-translate-x-1/2 before:bg-border last:before:hidden'

/** The sections as numbered steps connected by a line, then the exam (`exam`) as the last step. */
export function PathList({
  path,
  progress,
  lessonIds,
  recommendations,
  exam,
}: {
  path: LearningPath<SubtopicSummary>
  progress: ReadonlyMap<string, Progress> | undefined
  lessonIds: ReadonlySet<string> | undefined
  /** Review suggestion per subtopic id (shown compact below the step). */
  recommendations: ReadonlyMap<string, Recommendation>
  exam: ReactNode
}) {
  return (
    <ol>
      {path.steps.map(({ subtopic: s, status }, i) => {
        const p = progress?.get(s.id)
        const attempts = p?.attemptCount ?? 0
        const hasLesson = !!lessonIds?.has(s.id)
        const { lessonFirst, to } = entry(s.slug, attempts, hasLesson)
        const rec = recommendations.get(s.id)
        return (
          <li
            key={s.id}
            className={itemClass}
            aria-current={status === 'current' ? 'step' : undefined}
          >
            <Marker n={i + 1} />
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-4">
              <div className="min-w-0 flex-1">
                <h3 className="font-sans text-base leading-snug font-medium">
                  <Link
                    to={to}
                    className="inline-flex min-h-9 items-center underline-offset-4 hover:underline"
                  >
                    {s.title}
                  </Link>
                </h3>
                <div className="text-fine text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>{stageLabels[s.stage]}</span>
                  <PathStatus status={status} />
                </div>
                <ScoreBar score={p?.score ?? 0} attemptCount={attempts} className="mt-2" />
              </div>
              <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                {hasLesson && !lessonFirst && (
                  <Link to={`/app/lernen/${s.slug}`} className={buttonClass({ variant: 'ghost' })}>
                    <BookOpen aria-hidden="true" />
                    Erklärung
                  </Link>
                )}
                <Link to={to} className={buttonClass({ variant: 'outline' })}>
                  {lessonFirst ? 'Lernen' : 'Üben'}
                </Link>
              </div>
            </div>
            {rec && <RecommendationNote recommendation={rec} compact className="mt-2" />}
          </li>
        )
      })}
      <li className={itemClass}>
        <Marker n={path.steps.length + 1} />
        {exam}
      </li>
    </ol>
  )
}
