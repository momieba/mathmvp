import { Highlighter, TriangleAlert } from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router'
import { AppHeader } from '@/components/layout/AppHeader'
import { PageShell } from '@/components/layout/PageShell'
import { DiagramView } from '@/components/math/DiagramView'
import { RichText } from '@/components/math/RichText'
import { buttonClass } from '@/lib/buttonClass'
import { useSubtopic } from '@/features/learning/api'
import { Solution } from '@/features/learning/Feedback'
import { useLesson } from './api'
import { practiceDirectPath } from './paths'
import type { LessonContent } from './schema'

/** Lesson page of a subtopic: intro, explanation, rule, worked examples, typical mistakes. */
export function LessonPage() {
  const { slug = '' } = useParams()
  const subtopic = useSubtopic(slug)
  const lesson = useLesson(slug)
  const topic = subtopic.data?.topics

  const back = topic
    ? { to: `/app/thema/${topic.slug}`, label: topic.title }
    : { to: '/app', label: 'Meine Themen' }

  // No lesson (yet): straight to the exercises.
  if (lesson.isSuccess && lesson.data === null && subtopic.data) {
    return <Navigate to={practiceDirectPath(slug)} replace />
  }

  return (
    <PageShell width="reading" header={<AppHeader width="reading" back={back} />}>
      {subtopic.isPending || lesson.isPending ? (
        <p role="status" className="text-muted-foreground">
          Die Erklärung wird geladen …
        </p>
      ) : !subtopic.data ? (
        <div role="alert">
          <h1 className="text-h2">Diesen Abschnitt gibt es nicht.</h1>
          <Link to="/app" className={buttonClass({ variant: 'outline' }, 'mt-4')}>
            Zu meinen Themen
          </Link>
        </div>
      ) : lesson.error || !lesson.data ? (
        <div role="alert">
          <p className="text-destructive">
            Die Erklärung konnte nicht geladen werden. Lade die Seite neu oder üb direkt.
          </p>
          <Link to={practiceDirectPath(slug)} className={buttonClass({}, 'mt-4')}>
            Zu den Aufgaben
          </Link>
        </div>
      ) : (
        <LessonView title={subtopic.data.title} slug={slug} lesson={lesson.data} />
      )}
    </PageShell>
  )
}

function LessonView({
  title,
  slug,
  lesson,
}: {
  title: string
  slug: string
  lesson: LessonContent
}) {
  return (
    <article className="flex flex-col gap-10">
      <header>
        <p className="text-fine text-muted-foreground">Erklärung</p>
        <h1 className="text-title">{title}</h1>
        <p className="text-prose measure mt-4">
          <RichText text={lesson.intro} />
        </p>
      </header>

      <section aria-labelledby="explanation-heading">
        <h2 id="explanation-heading" className="text-h2">
          So geht’s
        </h2>
        <div className="text-prose measure mt-3">
          <RichText text={lesson.explanation} />
        </div>
        {lesson.diagram && <DiagramView diagram={lesson.diagram} />}
      </section>

      <aside
        aria-labelledby="rule-heading"
        className="bg-marker text-marker-foreground flex gap-3 rounded-lg p-4 sm:p-5"
      >
        <Highlighter aria-hidden="true" className="mt-1 size-6 shrink-0" />
        <div className="min-w-0">
          <h2 id="rule-heading" className="text-h3">
            Merke dir
          </h2>
          <p className="text-prose mt-1">
            <RichText text={lesson.rule} />
          </p>
        </div>
      </aside>

      {lesson.examples.map((example, i) => {
        const label = lesson.examples.length > 1 ? `Beispiel ${i + 1}` : 'Beispiel'
        return (
          <section key={i} aria-labelledby={`example-${i}`} className="flex flex-col gap-4">
            <h2 id={`example-${i}`} className="text-h2">
              {label}
            </h2>
            <div className="text-prose measure">
              <RichText text={example.prompt} />
            </div>
            {example.diagram && <DiagramView diagram={example.diagram} />}
            <Solution result={example} title="Rechenweg" headingLevel={3} />
          </section>
        )
      })}

      <section aria-labelledby="mistakes-heading">
        <h2 id="mistakes-heading" className="text-h2">
          Typische Fehler
        </h2>
        <ul className="mt-3 space-y-3">
          {lesson.mistakes.map((m, i) => (
            <li key={i} className="flex gap-3">
              <TriangleAlert aria-hidden="true" className="text-unclear mt-1 size-5 shrink-0" />
              <span className="text-prose min-w-0">
                <RichText text={m} />
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="border-t pt-6">
        <Link to={practiceDirectPath(slug)} className={buttonClass({}, 'text-lg')}>
          Jetzt üben
        </Link>
      </div>
    </article>
  )
}
