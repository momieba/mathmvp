export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      attempts: {
        Row: {
          answer: NonNullable<Json>
          correct: boolean
          created_at: string
          exercise_id: string
          feedback: Json | null
          id: string
          part_index: number | null
          run_id: string | null
          subtopic_id: string
          user_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          answer: NonNullable<Json>
          correct: boolean
          created_at?: string
          exercise_id: string
          feedback?: Json | null
          id?: string
          part_index?: number | null
          run_id?: string | null
          subtopic_id: string
          user_id: string
          weight?: number
        }
        Update: {
          answer?: NonNullable<Json>
          correct?: boolean
          created_at?: string
          exercise_id?: string
          feedback?: Json | null
          id?: string
          part_index?: number | null
          run_id?: string | null
          subtopic_id?: string
          user_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "attempts_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempts_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_answers: {
        Row: {
          answer: NonNullable<Json>
          answered_at: string
          correct: boolean
          exercise_id: string
          feedback: Json | null
          points: number
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer: NonNullable<Json>
          answered_at?: string
          correct: boolean
          exercise_id: string
          feedback?: Json | null
          points: number
          session_id: string
          user_id: string
        }
        Update: {
          answer?: NonNullable<Json>
          answered_at?: string
          correct?: boolean
          exercise_id?: string
          feedback?: Json | null
          points?: number
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_answers_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_answers_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_sessions: {
        Row: {
          deadline_at: string
          exercise_ids: string[]
          id: string
          max_points: number
          points: number | null
          started_at: string
          submitted_at: string | null
          topic_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          deadline_at: string
          exercise_ids: string[]
          id?: string
          max_points: number
          points?: number | null
          started_at?: string
          submitted_at?: string | null
          topic_id: string
          user_id: string
        }
        Update: {
          deadline_at?: string
          exercise_ids?: string[]
          id?: string
          max_points?: number
          points?: number | null
          started_at?: string
          submitted_at?: string | null
          topic_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_sessions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_part_skills: {
        Row: {
          exercise_id: string
          part_index: number
          skill_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          exercise_id: string
          part_index: number
          skill_id: string
          weight: number
        }
        Update: {
          exercise_id?: string
          part_index?: number
          skill_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "exercise_part_skills_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_part_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_placements: {
        Row: {
          difficulty: Database["public"]["Enums"]["difficulty"]
          exercise_id: string
          grade: number
          school_type: Database["public"]["Enums"]["school_type"]
          state: Database["public"]["Enums"]["state_code"]
        }
        ComputedFields: never
        Insert: {
          difficulty: Database["public"]["Enums"]["difficulty"]
          exercise_id: string
          grade: number
          school_type: Database["public"]["Enums"]["school_type"]
          state: Database["public"]["Enums"]["state_code"]
        }
        Update: {
          difficulty?: Database["public"]["Enums"]["difficulty"]
          exercise_id?: string
          grade?: number
          school_type?: Database["public"]["Enums"]["school_type"]
          state?: Database["public"]["Enums"]["state_code"]
        }
        Relationships: [
          {
            foreignKeyName: "exercise_placements_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_skills: {
        Row: {
          exercise_id: string
          skill_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          exercise_id: string
          skill_id: string
          weight: number
        }
        Update: {
          exercise_id?: string
          skill_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "exercise_skills_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_solutions: {
        Row: {
          answer: NonNullable<Json>
          exercise_id: string
          hints: NonNullable<Json>
          parts: Json | null
          solution: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answer: NonNullable<Json>
          exercise_id: string
          hints?: NonNullable<Json>
          parts?: Json | null
          solution: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          answer?: NonNullable<Json>
          exercise_id?: string
          hints?: NonNullable<Json>
          parts?: Json | null
          solution?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_solutions_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: true
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      exercises: {
        Row: {
          created_at: string
          diagram: Json | null
          id: string
          inspiration: string
          key: string
          presentation: NonNullable<Json>
          prompt: string
          published_at: string | null
          status: Database["public"]["Enums"]["content_status"]
          subtopic_id: string
          type: Database["public"]["Enums"]["exercise_type"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          diagram?: Json | null
          id?: string
          inspiration: string
          key: string
          presentation?: NonNullable<Json>
          prompt: string
          published_at?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          subtopic_id: string
          type: Database["public"]["Enums"]["exercise_type"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          diagram?: Json | null
          id?: string
          inspiration?: string
          key?: string
          presentation?: NonNullable<Json>
          prompt?: string
          published_at?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          subtopic_id?: string
          type?: Database["public"]["Enums"]["exercise_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercises_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      grading_requests: {
        Row: {
          created_at: string
          id: string
          kind: string
          outcome: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind?: string
          outcome?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          outcome?: string
          user_id?: string
        }
        Relationships: []
      }
      hint_usage: {
        Row: {
          exercise_id: string
          hint_index: number
          kind: Database["public"]["Enums"]["help_kind"]
          part_index: number | null
          used_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          exercise_id: string
          hint_index: number
          kind?: Database["public"]["Enums"]["help_kind"]
          part_index?: number | null
          used_at?: string
          user_id: string
        }
        Update: {
          exercise_id?: string
          hint_index?: number
          kind?: Database["public"]["Enums"]["help_kind"]
          part_index?: number | null
          used_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hint_usage_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          grade: number | null
          id: string
          onboarding_completed_at: string | null
          privacy_version: string | null
          role: Database["public"]["Enums"]["user_role"]
          school_type: Database["public"]["Enums"]["school_type"] | null
          state: Database["public"]["Enums"]["state_code"] | null
          terms_accepted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          grade?: number | null
          id: string
          onboarding_completed_at?: string | null
          privacy_version?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          school_type?: Database["public"]["Enums"]["school_type"] | null
          state?: Database["public"]["Enums"]["state_code"] | null
          terms_accepted_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          grade?: number | null
          id?: string
          onboarding_completed_at?: string | null
          privacy_version?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          school_type?: Database["public"]["Enums"]["school_type"] | null
          state?: Database["public"]["Enums"]["state_code"] | null
          terms_accepted_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      skill_events: {
        Row: {
          attempt_id: string | null
          created_at: string
          difficulty: Database["public"]["Enums"]["difficulty"] | null
          exercise_id: string
          id: string
          outcome: number
          part_index: number | null
          skill_id: string | null
          source: Database["public"]["Enums"]["skill_event_source"]
          subtopic_id: string | null
          user_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          attempt_id?: string | null
          created_at?: string
          difficulty?: Database["public"]["Enums"]["difficulty"] | null
          exercise_id: string
          id?: string
          outcome: number
          part_index?: number | null
          skill_id?: string | null
          source: Database["public"]["Enums"]["skill_event_source"]
          subtopic_id?: string | null
          user_id: string
          weight: number
        }
        Update: {
          attempt_id?: string | null
          created_at?: string
          difficulty?: Database["public"]["Enums"]["difficulty"] | null
          exercise_id?: string
          id?: string
          outcome?: number
          part_index?: number | null
          skill_id?: string | null
          source?: Database["public"]["Enums"]["skill_event_source"]
          subtopic_id?: string | null
          user_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "skill_events_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_events_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_events_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_events_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      skill_home_subtopics: {
        Row: {
          skill_id: string
          subtopic_id: string
        }
        ComputedFields: never
        Insert: {
          skill_id: string
          subtopic_id: string
        }
        Update: {
          skill_id?: string
          subtopic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "skill_home_subtopics_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_home_subtopics_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      skills: {
        Row: {
          category: Database["public"]["Enums"]["skill_category"]
          created_at: string
          description: string
          grade_from: number
          id: string
          parent_id: string | null
          slug: string
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["skill_category"]
          created_at?: string
          description: string
          grade_from: number
          id?: string
          parent_id?: string | null
          slug: string
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          category?: Database["public"]["Enums"]["skill_category"]
          created_at?: string
          description?: string
          grade_from?: number
          id?: string
          parent_id?: string | null
          slug?: string
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "skills_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      student_topics: {
        Row: {
          added_at: string
          topic_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          topic_id: string
          user_id?: string
        }
        Update: {
          added_at?: string
          topic_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_topics_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      subtopic_lessons: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          status: Database["public"]["Enums"]["content_status"]
          subtopic_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          status?: Database["public"]["Enums"]["content_status"]
          subtopic_id: string
          updated_at?: string
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          status?: Database["public"]["Enums"]["content_status"]
          subtopic_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subtopic_lessons_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: true
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      subtopic_placements: {
        Row: {
          grade: number
          school_type: Database["public"]["Enums"]["school_type"]
          source: string
          state: Database["public"]["Enums"]["state_code"]
          subtopic_id: string
        }
        ComputedFields: never
        Insert: {
          grade: number
          school_type: Database["public"]["Enums"]["school_type"]
          source: string
          state: Database["public"]["Enums"]["state_code"]
          subtopic_id: string
        }
        Update: {
          grade?: number
          school_type?: Database["public"]["Enums"]["school_type"]
          source?: string
          state?: Database["public"]["Enums"]["state_code"]
          subtopic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subtopic_placements_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      subtopic_prerequisites: {
        Row: {
          prerequisite_id: string
          subtopic_id: string
        }
        ComputedFields: never
        Insert: {
          prerequisite_id: string
          subtopic_id: string
        }
        Update: {
          prerequisite_id?: string
          subtopic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subtopic_prerequisites_prerequisite_id_fkey"
            columns: ["prerequisite_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subtopic_prerequisites_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      subtopics: {
        Row: {
          created_at: string
          description: string
          exercise_plan: NonNullable<Json>
          id: string
          learning_goals: string[]
          slug: string
          sort_order: number
          stage: Database["public"]["Enums"]["learning_stage"]
          title: string
          topic_id: string
          updated_at: string
          video_skip_reason: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          exercise_plan?: NonNullable<Json>
          id?: string
          learning_goals?: string[]
          slug: string
          sort_order?: number
          stage: Database["public"]["Enums"]["learning_stage"]
          title: string
          topic_id: string
          updated_at?: string
          video_skip_reason?: string | null
        }
        Update: {
          created_at?: string
          description?: string
          exercise_plan?: NonNullable<Json>
          id?: string
          learning_goals?: string[]
          slug?: string
          sort_order?: number
          stage?: Database["public"]["Enums"]["learning_stage"]
          title?: string
          topic_id?: string
          updated_at?: string
          video_skip_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subtopics_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      topics: {
        Row: {
          created_at: string
          description: string
          id: string
          slug: string
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          id?: string
          slug: string
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          slug?: string
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      videos: {
        Row: {
          created_at: string
          duration_seconds: number | null
          format: Database["public"]["Enums"]["video_format"]
          id: string
          key_points: string[]
          published_at: string | null
          sort_order: number
          status: Database["public"]["Enums"]["video_status"]
          subtopic_id: string
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          format: Database["public"]["Enums"]["video_format"]
          id?: string
          key_points?: string[]
          published_at?: string | null
          sort_order?: number
          status?: Database["public"]["Enums"]["video_status"]
          subtopic_id: string
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          format?: Database["public"]["Enums"]["video_format"]
          id?: string
          key_points?: string[]
          published_at?: string | null
          sort_order?: number
          status?: Database["public"]["Enums"]["video_status"]
          subtopic_id?: string
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "videos_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      my_recent_attempts: {
        Row: {
          correct: boolean | null
          created_at: string | null
          exercise_id: string | null
          part_index: number | null
          run_id: string | null
          subtopic_id: string | null
          weight: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "attempts_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempts_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
      my_skill_events: {
        Row: {
          created_at: string | null
          difficulty: Database["public"]["Enums"]["difficulty"] | null
          outcome: number | null
          skill_id: string | null
          subtopic_id: string | null
          weight: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "skill_events_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_events_subtopic_id_fkey"
            columns: ["subtopic_id"]
            isOneToOne: false
            referencedRelation: "subtopics"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      finish_exam: { Args: { p_session_id: string }; Returns: Json }
      get_hint: {
        Args: { p_exercise_id: string; p_index: number }
        Returns: string
      }
      get_part_hint: {
        Args: { p_exercise_id: string; p_index: number; p_part: number }
        Returns: string
      }
      record_graded_skill_evidence: {
        Args: { p_attempt_id: string; p_error_skills: string[] }
        Returns: undefined
      }
      reveal_solution_step: {
        Args: { p_exercise_id: string; p_part_index?: number; p_step: number }
        Returns: Json
      }
      search_topics: {
        Args: { p_query: string }
        Returns: {
          description: string
          matched: string
          score: number
          slug: string
          title: string
          topic_id: string
        }[]
      }
      start_exam: {
        Args: {
          p_topic_id: string
          p_types: Database["public"]["Enums"]["exercise_type"][]
        }
        Returns: Json
      }
      submit_answer: {
        Args: { p_answer: Json; p_exercise_id: string }
        Returns: Json
      }
      submit_exam_answer: {
        Args: { p_answer: Json; p_exercise_id: string; p_session_id: string }
        Returns: undefined
      }
      submit_part_answer: {
        Args: {
          p_answer: Json
          p_exercise_id: string
          p_part: number
          p_run_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      content_status: "review" | "published" | "archived"
      difficulty: "leicht" | "mittel" | "schwer" | "sehr_schwer"
      exercise_type:
        | "multiple_choice"
        | "numeric"
        | "term"
        | "matching"
        | "cloze"
        | "true_false"
        | "ordering"
        | "handwritten"
        | "multipart"
      help_kind: "hint" | "ai_hint" | "step"
      learning_stage: "einstieg" | "grundlagen" | "vertiefung" | "anwendung"
      school_type:
        | "gymnasium"
        | "realschule"
        | "gesamtschule"
        | "hauptschule"
        | "mittelschule"
        | "oberschule"
        | "sekundarschule"
        | "stadtteilschule"
      skill_category:
        | "arithmetik"
        | "algebra"
        | "geometrie"
        | "funktionen"
        | "stochastik"
        | "allgemein"
      skill_event_source: "practice" | "exam"
      state_code:
        | "BW"
        | "BY"
        | "BE"
        | "BB"
        | "HB"
        | "HH"
        | "HE"
        | "MV"
        | "NI"
        | "NW"
        | "RP"
        | "SL"
        | "SN"
        | "ST"
        | "SH"
        | "TH"
      user_role: "student" | "parent" | "teacher" | "admin"
      video_format: "explainer" | "short"
      video_status: "planned" | "produced" | "published"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      content_status: ["review", "published", "archived"],
      difficulty: ["leicht", "mittel", "schwer", "sehr_schwer"],
      exercise_type: [
        "multiple_choice",
        "numeric",
        "term",
        "matching",
        "cloze",
        "true_false",
        "ordering",
        "handwritten",
        "multipart",
      ],
      help_kind: ["hint", "ai_hint", "step"],
      learning_stage: ["einstieg", "grundlagen", "vertiefung", "anwendung"],
      school_type: [
        "gymnasium",
        "realschule",
        "gesamtschule",
        "hauptschule",
        "mittelschule",
        "oberschule",
        "sekundarschule",
        "stadtteilschule",
      ],
      skill_category: [
        "arithmetik",
        "algebra",
        "geometrie",
        "funktionen",
        "stochastik",
        "allgemein",
      ],
      skill_event_source: ["practice", "exam"],
      state_code: [
        "BW",
        "BY",
        "BE",
        "BB",
        "HB",
        "HH",
        "HE",
        "MV",
        "NI",
        "NW",
        "RP",
        "SL",
        "SN",
        "ST",
        "SH",
        "TH",
      ],
      user_role: ["student", "parent", "teacher", "admin"],
      video_format: ["explainer", "short"],
      video_status: ["planned", "produced", "published"],
    },
  },
} as const
