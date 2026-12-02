-- Lesson page per subtopic (src/features/lessons/schema.ts). One row per subtopic; `content` holds
-- the validated lesson JSON (without the subtopic reference). Written by the import script
-- (service role) or admins. Students read only published lessons; status reuses content_status
-- (review = draft, published, archived).

create table public.subtopic_lessons (
  subtopic_id uuid primary key references public.subtopics (id) on delete cascade,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  status public.content_status not null default 'review',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index subtopic_lessons_status_idx on public.subtopic_lessons (status);

create trigger subtopic_lessons_set_updated_at before update on public.subtopic_lessons
  for each row execute function public.set_updated_at();

alter table public.subtopic_lessons enable row level security;

revoke all on public.subtopic_lessons from anon;

create policy "subtopic_lessons: signed-in read published" on public.subtopic_lessons
  for select to authenticated
  using (status = 'published' or (select private.is_admin()));
create policy "subtopic_lessons: admin can insert" on public.subtopic_lessons
  for insert to authenticated with check ((select private.is_admin()));
create policy "subtopic_lessons: admin can update" on public.subtopic_lessons
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "subtopic_lessons: admin can delete" on public.subtopic_lessons
  for delete to authenticated using ((select private.is_admin()));
