-- Exercises with sub-tasks (docs/specs/2026-12-15-teilaufgaben.md, stage 2, migration B).
-- Practice: part by part; every answered part is one row in attempts, grouped by run_id (one
-- run = one attempt at the whole exercise). The score in the app counts runs, not parts.
--   * exercise_solutions.parts   answers/solutions/hints/followUp per part (not readable by students)
--   * exercise_part_skills       skill tags per part (union stays in exercise_skills)
--   * attempts / hint_usage / skill_events   part_index (+ run_id, weight on attempts)
--   * my_recent_attempts         window = last 15 runs per subtopic, new columns appended
--   * private.record_skill_evidence          generalised with p_part / p_share
--   * submit_part_answer, get_part_hint      public RPCs (SECURITY DEFINER)
-- submit_answer / get_hint stay unchanged: check_answer raises 22023 for multipart, and the
-- exercise-level hints of a multipart exercise are always [] (part hints live in parts).

-- Content ---------------------------------------------------------------------------------------
-- One entry per part, in order: { type, answer, solution, hints, points, dependsOn?, followUp? }.
-- Null for exercises without parts; for multipart, answer/solution are '{}' and hints '[]'.
alter table public.exercise_solutions add column parts jsonb
  check (parts is null or jsonb_typeof(parts) = 'array');

create table public.exercise_part_skills (
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  part_index smallint not null check (part_index between 0 and 5),
  skill_id uuid not null references public.skills (id) on delete restrict,
  weight numeric(3, 2) not null check (weight in (0.25, 0.5, 1)),
  primary key (exercise_id, part_index, skill_id)
);

create index exercise_part_skills_skill_idx on public.exercise_part_skills (skill_id);

alter table public.exercise_part_skills enable row level security;
revoke all on public.exercise_part_skills from anon;

-- Same rules as exercise_skills: tags reveal no solution.
create policy "exercise_part_skills: signed-in can read" on public.exercise_part_skills
  for select to authenticated using (true);
create policy "exercise_part_skills: admin can insert" on public.exercise_part_skills
  for insert to authenticated with check ((select private.is_admin()));
create policy "exercise_part_skills: admin can update" on public.exercise_part_skills
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "exercise_part_skills: admin can delete" on public.exercise_part_skills
  for delete to authenticated using ((select private.is_admin()));

-- User data -------------------------------------------------------------------------------------
-- weight = share of the part in the run (points_i / sum of points); 1 for exercises without parts.
alter table public.attempts
  add column part_index smallint check (part_index between 0 and 5),
  add column run_id uuid,
  add column weight numeric(4, 3) not null default 1 check (weight > 0 and weight <= 1),
  add constraint attempts_part_run_check check ((part_index is null) = (run_id is null));

-- one answer per part and run (also serialises concurrent submissions of the same part)
create unique index attempts_run_part_idx on public.attempts (run_id, part_index)
  where run_id is not null;

alter table public.hint_usage
  add column part_index smallint check (part_index between 0 and 5);
alter table public.skill_events
  add column part_index smallint check (part_index between 0 and 5);

-- Last 15 runs per subtopic (a run without parts = the attempt itself). Columns only appended.
create or replace view public.my_recent_attempts
with (security_invoker = true)
as
select subtopic_id, exercise_id, correct, created_at, run_id, part_index, weight
from (
  select
    a.subtopic_id, a.exercise_id, a.correct, a.created_at, a.run_id, a.part_index, a.weight,
    dense_rank() over (
      partition by a.subtopic_id order by a.run_started desc, a.run_key desc
    ) as rn
  from (
    select
      x.*,
      coalesce(x.run_id, x.id) as run_key,
      min(x.created_at) over (partition by coalesce(x.run_id, x.id)) as run_started
    from public.attempts x
    where x.user_id = (select auth.uid())
  ) a
) ranked
where rn <= 15;

-- Evidence --------------------------------------------------------------------------------------
-- Same rules as before (see the comment in 20261202123843_skill_events.sql); new for sub-tasks:
--   p_part   index of the answered part: tags from exercise_part_skills, hints of that part,
--            hint discount counts hints of that part since its previous attempt; events get part_index
--   p_share  share of the part in the exercise (points_i / sum): the Fach-Skill event weight is
--            multiplied by it, so a whole multipart exercise gives the subtopic at most as much
--            evidence as one exercise without parts. Basis-skill events keep the tag weight.
drop function private.record_skill_evidence(
  uuid, uuid, uuid, public.skill_event_source, numeric, text[]
);

create function private.record_skill_evidence(
  p_user_id uuid,
  p_exercise_id uuid,
  p_attempt_id uuid,
  p_source public.skill_event_source,
  p_outcome numeric,
  p_error_skills text[] default null,
  p_part smallint default null,
  p_share numeric default 1
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ex public.exercises;
  v_difficulty public.difficulty;
  v_total_hints integer := 0;
  v_used_hints integer := 0;
  v_last_attempt timestamptz;
  v_credit numeric := p_outcome; -- outcome of a right answer after the hint discount
  v_named uuid[] := '{}';
  v_named_subtopic boolean := false;
  v_blame boolean;
  v_subtopic_outcome numeric;
  v_subtopic_weight numeric;
begin
  if p_outcome is null or p_outcome < 0 or p_outcome > 1 then
    raise exception 'outcome out of range' using errcode = '22023';
  end if;
  if p_share is null or p_share <= 0 or p_share > 1 then
    raise exception 'share out of range' using errcode = '22023';
  end if;

  select * into v_ex from public.exercises where id = p_exercise_id;
  if not found then
    return;
  end if;

  -- difficulty in the student's own placement, else the easiest placement (as in start_exam)
  select p.difficulty into v_difficulty
  from public.exercise_placements p
  left join public.profiles pr on pr.id = p_user_id
  where p.exercise_id = p_exercise_id
  order by coalesce(
             p.state = pr.state and p.school_type = pr.school_type and p.grade = pr.grade, false
           ) desc,
           p.difficulty
  limit 1;

  -- hint discount: right answers in practice only (hints of the exercise resp. of the part)
  if p_source = 'practice' and p_outcome >= 1 then
    select case
             when p_part is null then jsonb_array_length(s.hints)
             else coalesce(jsonb_array_length(s.parts -> p_part::int -> 'hints'), 0)
           end
    into v_total_hints
    from public.exercise_solutions s where s.exercise_id = p_exercise_id;
    if coalesce(v_total_hints, 0) > 0 then
      select max(a.created_at) into v_last_attempt
      from public.attempts a
      where a.user_id = p_user_id and a.exercise_id = p_exercise_id
        and a.part_index is not distinct from p_part
        and a.id is distinct from p_attempt_id;
      select count(distinct h.hint_index) into v_used_hints
      from public.hint_usage h
      where h.user_id = p_user_id and h.exercise_id = p_exercise_id
        and h.part_index is not distinct from p_part
        and h.used_at > coalesce(v_last_attempt, '-infinity'::timestamptz);
      v_credit := round(1 - 0.75 * least(v_used_hints, v_total_hints)::numeric / v_total_hints, 3);
    end if;
  end if;

  -- named error skills (only meaningful for wrong answers)
  if p_outcome = 0 and coalesce(cardinality(p_error_skills), 0) > 0 then
    select coalesce(array_agg(sk.id), '{}') into v_named
    from public.skills sk where sk.slug = any (p_error_skills);
    v_named_subtopic := exists (
      select 1 from public.subtopics st
      where st.id = v_ex.subtopic_id and st.slug = any (p_error_skills)
    );
  end if;
  v_blame := p_outcome = 0 and (cardinality(v_named) > 0 or v_named_subtopic);

  -- Fach-Skill (subtopic), weighted by the share of the part
  if v_blame and not v_named_subtopic then
    v_subtopic_outcome := 0.5;
    v_subtopic_weight := 0.5;
  else
    v_subtopic_outcome := case when p_outcome >= 1 then v_credit else p_outcome end;
    v_subtopic_weight := 1;
  end if;
  insert into public.skill_events
    (user_id, subtopic_id, exercise_id, attempt_id, source, outcome, weight, difficulty, part_index)
  values
    (p_user_id, v_ex.subtopic_id, p_exercise_id, p_attempt_id, p_source,
     v_subtopic_outcome, greatest(round(v_subtopic_weight * p_share, 3), 0.001), v_difficulty,
     p_part);

  -- tagged basis skills (of the exercise resp. of the part)
  insert into public.skill_events
    (user_id, skill_id, exercise_id, attempt_id, source, outcome, weight, difficulty, part_index)
  select
    p_user_id, t.skill_id, p_exercise_id, p_attempt_id, p_source,
    case
      when t.skill_id = any (v_named) then 0
      when p_outcome >= 1 then v_credit
      when v_blame then 1
      else p_outcome
    end,
    case
      when t.skill_id = any (v_named) then 1
      when p_outcome >= 1 then t.weight
      when v_blame then 0.5 * t.weight
      when p_outcome = 0 then 0.3 * t.weight
      else t.weight
    end,
    v_difficulty,
    p_part
  from private.skill_tags(p_exercise_id, p_part) t;

  -- named but not tagged (exists in the catalog): evidence anyway
  insert into public.skill_events
    (user_id, skill_id, exercise_id, attempt_id, source, outcome, weight, difficulty, part_index)
  select p_user_id, n.id, p_exercise_id, p_attempt_id, p_source, 0, 1, v_difficulty, p_part
  from unnest(v_named) as n(id)
  where not exists (
    select 1 from private.skill_tags(p_exercise_id, p_part) t where t.skill_id = n.id
  );
end;
$$;

-- Skill tags of an exercise (p_part null) or of one of its parts.
create function private.skill_tags(p_exercise_id uuid, p_part smallint)
returns table (skill_id uuid, weight numeric)
language sql
stable
set search_path = ''
as $$
  select t.skill_id, t.weight from public.exercise_skills t
  where p_part is null and t.exercise_id = p_exercise_id
  union all
  select t.skill_id, t.weight from public.exercise_part_skills t
  where p_part is not null and t.exercise_id = p_exercise_id and t.part_index = p_part
$$;

revoke execute on function private.skill_tags(uuid, smallint) from public, anon, authenticated;
revoke execute on function private.record_skill_evidence(
  uuid, uuid, uuid, public.skill_event_source, numeric, text[], smallint, numeric
) from public, anon, authenticated;

-- Handwriting (Edge Function, service role): part and share now come from the attempt.
create or replace function public.record_graded_skill_evidence(p_attempt_id uuid, p_error_skills text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts;
begin
  select * into v_attempt from public.attempts where id = p_attempt_id;
  if not found then
    raise exception 'attempt not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.skill_events where attempt_id = p_attempt_id) then
    return;
  end if;
  perform private.record_skill_evidence(
    v_attempt.user_id, v_attempt.exercise_id, v_attempt.id, 'practice',
    case when v_attempt.correct then 1 else 0 end, p_error_skills,
    v_attempt.part_index, v_attempt.weight
  );
end;
$$;

-- Public RPCs -----------------------------------------------------------------------------------
-- Checks ONE part (numeric / multiple choice) of a multipart exercise in practice, records the
-- attempt (part_index, run_id, weight = points share) and the evidence in the same transaction,
-- and only then returns answer and solution of THIS part.
--   p_run_id   chosen by the client per run (uuid); must not belong to another user or exercise
--   p_answer   { value } / { selected } as in submit_answer, or { skipped: true } ("Lösung zeigen":
--              counts as wrong, also allowed for handwritten parts)
-- Handwritten parts are graded by the Edge Function grade-handwriting (stage 4).
create function public.submit_part_answer(
  p_exercise_id uuid, p_part integer, p_answer jsonb, p_run_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ex public.exercises;
  v_parts jsonb;
  v_part jsonb;
  v_type public.exercise_type;
  v_skipped boolean := coalesce((p_answer ->> 'skipped')::boolean, false);
  v_total_points numeric;
  v_share numeric;
  v_correct boolean;
  v_attempt_id uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_run_id is null or p_part is null then
    raise exception 'run and part are required' using errcode = '22023';
  end if;

  select * into v_ex from public.exercises
  where id = p_exercise_id and status = 'published' and type = 'multipart';
  if not found then
    raise exception 'exercise not found' using errcode = 'P0002';
  end if;
  select s.parts into v_parts from public.exercise_solutions s where s.exercise_id = p_exercise_id;
  v_part := v_parts -> p_part;
  if v_part is null or p_part < 0 then
    raise exception 'part not found' using errcode = 'P0002';
  end if;
  v_type := (v_part ->> 'type')::public.exercise_type;
  if v_type = 'handwritten' and not v_skipped then
    raise exception 'handwritten parts are graded by grade-handwriting' using errcode = '22023';
  end if;

  -- a run belongs to one user and one exercise; each part once per run
  if exists (
    select 1 from public.attempts a
    where a.run_id = p_run_id and (a.user_id <> v_uid or a.exercise_id <> p_exercise_id)
  ) then
    raise exception 'run belongs to another exercise' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.attempts a where a.run_id = p_run_id and a.part_index = p_part
  ) then
    raise exception 'part already answered in this run' using errcode = '23505';
  end if;

  v_correct := not v_skipped and private.check_answer(v_type, p_answer, v_part -> 'answer');

  select sum(coalesce((p ->> 'points')::numeric, 1)) into v_total_points
  from jsonb_array_elements(v_parts) p;
  v_share := round(coalesce((v_part ->> 'points')::numeric, 1) / v_total_points, 3);

  insert into public.attempts
    (user_id, exercise_id, subtopic_id, correct, answer, part_index, run_id, weight)
  values
    (v_uid, v_ex.id, v_ex.subtopic_id, v_correct, coalesce(p_answer, '{}'::jsonb),
     p_part, p_run_id, v_share)
  returning id into v_attempt_id;

  perform private.record_skill_evidence(
    v_uid, v_ex.id, v_attempt_id, 'practice', case when v_correct then 1 else 0 end, null,
    p_part::smallint, v_share
  );

  return jsonb_build_object(
    'correct', v_correct,
    'answer', v_part -> 'answer',
    'solution', v_part -> 'solution'
  );
end;
$$;

revoke execute on function public.submit_part_answer(uuid, integer, jsonb, uuid) from public, anon;
grant execute on function public.submit_part_answer(uuid, integer, jsonb, uuid) to authenticated;

-- Hint p_index of part p_part; protocols it like get_hint (once per hint since the previous
-- attempt at this part).
create function public.get_part_hint(p_exercise_id uuid, p_part integer, p_index integer)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hint text;
  v_last_attempt timestamptz;
begin
  if v_uid is null or p_part is null or p_part < 0 or p_index is null or p_index < 0 then
    return null;
  end if;

  select s.parts -> p_part -> 'hints' ->> p_index into v_hint
  from public.exercise_solutions s
  join public.exercises e on e.id = s.exercise_id
  where s.exercise_id = p_exercise_id and e.status = 'published' and e.type = 'multipart';

  if v_hint is not null then
    select max(a.created_at) into v_last_attempt
    from public.attempts a
    where a.user_id = v_uid and a.exercise_id = p_exercise_id and a.part_index = p_part;

    if not exists (
      select 1 from public.hint_usage h
      where h.user_id = v_uid and h.exercise_id = p_exercise_id and h.part_index = p_part
        and h.hint_index = p_index
        and h.used_at > coalesce(v_last_attempt, '-infinity'::timestamptz)
    ) then
      insert into public.hint_usage (user_id, exercise_id, hint_index, part_index)
      values (v_uid, p_exercise_id, p_index, p_part);
    end if;
  end if;

  return v_hint;
end;
$$;

revoke execute on function public.get_part_hint(uuid, integer, integer) from public, anon;
grant execute on function public.get_part_hint(uuid, integer, integer) to authenticated;
