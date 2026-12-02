import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { lessonContentSchema, type LessonContent } from './schema'

const keys = {
  lesson: (slug: string) => ['lesson', slug] as const,
  available: (ids: string[]) => ['lessons-available', ...ids] as const,
}

/** The published lesson of a subtopic (RLS hides the others), or null if there is none. */
export function useLesson(slug: string) {
  return useQuery({
    queryKey: keys.lesson(slug),
    queryFn: async (): Promise<LessonContent | null> => {
      const { data, error } = await supabase
        .from('subtopic_lessons')
        .select('content, subtopics!inner(slug)')
        .eq('subtopics.slug', slug)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const parsed = lessonContentSchema.safeParse(data.content)
      if (!parsed.success) {
        // A broken draft must not break practising: behave as if there were no lesson.
        console.error(`lesson "${slug}" is invalid`, parsed.error)
        return null
      }
      return parsed.data
    },
  })
}

/** Ids of the given subtopics that have a lesson page (content itself is not loaded). */
export function useLessonAvailability(subtopicIds: readonly string[]) {
  const ids = [...subtopicIds].sort()
  return useQuery({
    queryKey: keys.available(ids),
    enabled: ids.length > 0,
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await supabase
        .from('subtopic_lessons')
        .select('subtopic_id')
        .in('subtopic_id', ids)
      if (error) throw error
      return new Set(data.map((r) => r.subtopic_id))
    },
  })
}
