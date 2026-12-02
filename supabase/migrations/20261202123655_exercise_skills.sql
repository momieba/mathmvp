-- Basis-skill tags of exercises (docs/specs/2026-11-25-skill-modell-und-wiederholung.md, stage 3).
-- Weight: 1 = core of the exercise, 0.5 = essential intermediate step, 0.25 = occurs on the side.
-- The exercise's own subtopic is implicitly the topic skill and is not tagged.
-- Content table: written by the import script (service role) or admins; readable when signed in
-- (the tags reveal no solution).

create table public.exercise_skills (
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete restrict,
  weight numeric(3, 2) not null check (weight in (0.25, 0.5, 1)),
  primary key (exercise_id, skill_id)
);

create index exercise_skills_skill_idx on public.exercise_skills (skill_id);

alter table public.exercise_skills enable row level security;
revoke all on public.exercise_skills from anon;

create policy "exercise_skills: signed-in can read" on public.exercise_skills
  for select to authenticated using (true);
create policy "exercise_skills: admin can insert" on public.exercise_skills
  for insert to authenticated with check ((select private.is_admin()));
create policy "exercise_skills: admin can update" on public.exercise_skills
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "exercise_skills: admin can delete" on public.exercise_skills
  for delete to authenticated using ((select private.is_admin()));
