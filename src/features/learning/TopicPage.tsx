import { Link, useNavigate, useParams } from 'react-router'
import { AppHeader } from '@/components/layout/AppHeader'
import { PageShell } from '@/components/layout/PageShell'
import { Button } from '@/components/ui/button'
import { useLessonAvailability } from '@/features/lessons/api'
import { buttonClass } from '@/lib/buttonClass'
import {
  useAddTopic,
  useMyTopics,
  usePrerequisites,
  useProgress,
  usePublishedVideos,
  useRemoveTopic,
  useTopic,
} from './api'
import { ExamSection } from './exam/ExamSection'
import { buildLearningPath } from './path'
import { NextCard, PathList } from './PathView'
import { recommend, type Recommendation } from './recommendations'
import { ScoreBar } from './ScoreBar'
import { topicProgress } from './score'

/** Detail view of one topic: overall progress, exam, and the learning path with its sections. */
export function TopicPage() {
  const { slug = '' } = useParams()
  const topic = useTopic(slug)
  const myTopics = useMyTopics()
  const progress = useProgress()
  const add = useAddTopic()
  const remove = useRemoveTopic()
  const navigate = useNavigate()

  const data = topic.data
  const subtopicIds = data?.subtopics.map((s) => s.id) ?? []
  const prerequisites = usePrerequisites(subtopicIds)
  const videos = usePublishedVideos([
    ...subtopicIds,
    ...[...(prerequisites.data?.values() ?? [])].flat().map((p) => p.id),
  ])
  const lessons = useLessonAvailability(subtopicIds)
  const path = data
    ? buildLearningPath({
        subtopics: data.subtopics,
        progress: progress.data,
        prerequisites: prerequisites.data,
      })
    : null
  const recommendations = new Map<string, Recommendation>()
  if (data && progress.data) {
    for (const s of data.subtopics) {
      const r = recommend({
        subtopicId: s.id,
        progress: progress.data,
        prerequisites: prerequisites.data?.get(s.id) ?? [],
        videos: videos.data,
      })
      if (r) recommendations.set(s.id, r)
    }
  }
  const added = !!data && !!myTopics.data?.some((t) => t.id === data.id)
  const total = data
    ? topicProgress(
        data.subtopics.map((s) => s.id),
        progress.data,
      )
    : null

  return (
    <PageShell header={<AppHeader back={{ to: '/app', label: 'Meine Themen' }} />}>
      {topic.isPending ? (
        <p role="status" className="text-muted-foreground">
          Das Thema wird geladen …
        </p>
      ) : topic.error ? (
        <p role="alert" className="text-destructive">
          Das Thema konnte nicht geladen werden. Lade die Seite neu.
        </p>
      ) : !data ? (
        <div role="alert">
          <h1 className="text-h2">Dieses Thema gibt es nicht.</h1>
          <Link to="/app" className={buttonClass({ variant: 'outline' }, 'mt-4')}>
            Zu meinen Themen
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          <section>
            <h1 className="text-title">{data.title}</h1>
            <p className="text-muted-foreground measure mt-2">{data.description}</p>
            {total && (
              <ScoreBar score={total.score} attemptCount={total.attemptCount} className="mt-4" />
            )}
          </section>

          {path && progress.data && !lessons.isPending && (
            <NextCard
              path={path}
              progress={progress.data}
              lessonIds={lessons.data}
              examPath={`/app/thema/${data.slug}/pruefung`}
            />
          )}

          <section aria-labelledby="path-heading">
            <h2 id="path-heading" className="text-h2 mb-6">
              Dein Lernpfad
            </h2>
            {path && (
              <PathList
                path={path}
                progress={progress.data}
                lessonIds={lessons.data}
                recommendations={recommendations}
                exam={
                  <ExamSection topicId={data.id} topicSlug={data.slug} ready={path.examReady} />
                }
              />
            )}
          </section>

          <div>
            {added ? (
              <Button
                variant="ghost"
                className="text-muted-foreground"
                disabled={remove.isPending}
                onClick={() => remove.mutate(data.id, { onSuccess: () => void navigate('/app') })}
              >
                Aus meinen Themen entfernen
              </Button>
            ) : (
              myTopics.data && (
                <Button disabled={add.isPending} onClick={() => add.mutate(data.id)}>
                  Zu meinen Themen hinzufügen
                </Button>
              )
            )}
          </div>
        </div>
      )}
    </PageShell>
  )
}
