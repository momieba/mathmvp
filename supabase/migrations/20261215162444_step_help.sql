-- "Wo hänge ich?" (docs/specs/2026-12-15-wo-haenge-ich.md, stage 1): help below the exercise.
--   * hint_usage.kind            static hint / AI hint (Edge Function step-hint) / revealed step
--   * grading_requests.kind      separate per-user quota for AI hints ('hint'), outcome 'hinted'
--   * private.in_open_exam       no help for exercises of a running exam (also closes the gap
--                                that get_hint answered during an exam, e.g. from a second tab)
--   * reveal_solution_step       reveals one step of the model solution (with preceding notes)
--   * private.help_credit        single source of the help discount (replaces 1 - 0.75 * h/H)
-- Neither images nor hint texts are stored anywhere.

create type public.help_kind as enum ('hint', 'ai_hint', 'step');

-- hint_index per kind: static hint index / target step of the AI hint / revealed step (0-based,
-- raw index into solution.steps)
alter table public.hint_usage
  add column kind public.help_kind not null default 'hint';

alter table public.grading_requests
  add column kind text not null default 'grade' check (kind in ('grade', 'hint'));
alter table public.grading_requests drop constraint grading_requests_outcome_check;
alter table public.grading_requests add constraint grading_requests_outcome_check
  check (outcome in ('graded', 'unreadable', 'error', 'hinted'));
create index grading_requests_user_kind_created_idx
  on public.grading_requests (user_id, kind, created_at desc);

-- Exam lock ---------------------------------------------------------------------------------------
create function private.in_open_exam(p_user_id uuid, p_exercise_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exam_sessions s
    where s.user_id = p_user_id
      and s.submitted_at is null
      and now() <= s.deadline_at + private.exam_grace()
      and p_exercise_id = any (s.exercise_ids)
  )
$$;

revoke execute on function private.in_open_exam(uuid, uuid) from public, anon, authenticated;
grant execute on function private.in_open_exam(uuid, uuid) to service_role;

-- Model solution of an exercise (p_part null) or of one of its parts --------------------------------
create function private.solution_of(p_exercise_id uuid, p_part smallint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_part is null then s.solution else s.parts -> p_part::int -> 'solution' end
  from public.exercise_solutions s
  where s.exercise_id = p_exercise_id
$$;

-- Index of the last revealable step (one with `math` or `text`; note-only steps are revealed
-- together with the next step), null if there is none.
create function private.last_revealable_step(p_steps jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select max(t.ord - 1)::int
  from jsonb_array_elements(coalesce(p_steps, '[]'::jsonb)) with ordinality as t(step, ord)
  where t.step ? 'math' or t.step ? 'text'
$$;

revoke execute on function private.solution_of(uuid, smallint) from public, anon, authenticated;
revoke execute on function private.last_revealable_step(jsonb) from public, anon, authenticated;

-- Help discount -----------------------------------------------------------------------------------
-- Credit of a RIGHT answer in practice after help since the previous attempt at this exercise
-- (resp. part); callers apply it only to right answers. Assumptions (user decision 15.12.2026):
--   static hint (per distinct index) 0.10, AI hint (per delivered hint) 0.10, hints together at
--   most 0.30; revealed step (per distinct step) 0.20; last revealable step revealed → 0.
--   credit = max(0, 1 - min(0.30, 0.10 * h) - 0.20 * r)
create function private.help_credit(
  p_user_id uuid, p_exercise_id uuid, p_attempt_id uuid, p_part smallint default null
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz;
  v_hints integer;
  v_steps integer;
  v_last integer;
  v_last_revealed boolean;
begin
  select max(a.created_at) into v_since
  from public.attempts a
  where a.user_id = p_user_id and a.exercise_id = p_exercise_id
    and a.part_index is not distinct from p_part
    and a.id is distinct from p_attempt_id;
  v_since := coalesce(v_since, '-infinity'::timestamptz);

  select
    count(distinct h.hint_index) filter (where h.kind = 'hint')
      + count(*) filter (where h.kind = 'ai_hint'),
    count(distinct h.hint_index) filter (where h.kind = 'step')
  into v_hints, v_steps
  from public.hint_usage h
  where h.user_id = p_user_id and h.exercise_id = p_exercise_id
    and h.part_index is not distinct from p_part
    and h.used_at > v_since;

  v_last := private.last_revealable_step(private.solution_of(p_exercise_id, p_part) -> 'steps');
  v_last_revealed := v_last is not null and exists (
    select 1 from public.hint_usage h
    where h.user_id = p_user_id and h.exercise_id = p_exercise_id
      and h.part_index is not distinct from p_part
      and h.kind = 'step' and h.hint_index >= v_last and h.used_at > v_since
  );
  if v_last_revealed then
    return 0;
  end if;
  return greatest(0, round(1 - least(0.30, 0.10 * v_hints) - 0.20 * v_steps, 3));
end;
$$;

revoke execute on function private.help_credit(uuid, uuid, uuid, smallint)
  from public, anon, authenticated;

-- Evidence: same as before, hint block replaced by help_credit ----------------------------------------
create or replace function private.record_skill_evidence(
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
  v_credit numeric := p_outcome; -- outcome of a right answer after the help discount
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

  -- help discount: right answers in practice only (no help in exams)
  if p_source = 'practice' and p_outcome >= 1 then
    v_credit := private.help_credit(p_user_id, p_exercise_id, p_attempt_id, p_part);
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

-- Hints: unchanged, plus the exam lock ---------------------------------------------------------------
create or replace function public.get_hint(p_exercise_id uuid, p_index integer)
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
  if v_uid is null or private.in_open_exam(v_uid, p_exercise_id) then
    return null;
  end if;

  select s.hints ->> p_index into v_hint
  from public.exercise_solutions s
  join public.exercises e on e.id = s.exercise_id
  where s.exercise_id = p_exercise_id and e.status = 'published';

  if v_hint is not null and p_index >= 0 then
    select max(a.created_at) into v_last_attempt
    from public.attempts a
    where a.user_id = v_uid and a.exercise_id = p_exercise_id;

    if not exists (
      select 1 from public.hint_usage h
      where h.user_id = v_uid and h.exercise_id = p_exercise_id and h.hint_index = p_index
        and h.kind = 'hint' and h.part_index is null
        and h.used_at > coalesce(v_last_attempt, '-infinity'::timestamptz)
    ) then
      insert into public.hint_usage (user_id, exercise_id, hint_index)
      values (v_uid, p_exercise_id, p_index);
    end if;
  end if;

  return v_hint;
end;
$$;

create or replace function public.get_part_hint(p_exercise_id uuid, p_part integer, p_index integer)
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
  if v_uid is null or p_part is null or p_part < 0 or p_index is null or p_index < 0
     or private.in_open_exam(v_uid, p_exercise_id) then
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
        and h.hint_index = p_index and h.kind = 'hint'
        and h.used_at > coalesce(v_last_attempt, '-infinity'::timestamptz)
    ) then
      insert into public.hint_usage (user_id, exercise_id, hint_index, part_index)
      values (v_uid, p_exercise_id, p_index, p_part);
    end if;
  end if;

  return v_hint;
end;
$$;

-- Reveal a step ------------------------------------------------------------------------------------
-- Returns { index, steps, last, result? } for the revealable step at or after p_step: `steps` are
-- the note-only steps directly before it plus the step itself (raw indices, 0-based), `last` = it
-- is the last revealable step (then also `result`). Protocols kind 'step' once per step since the
-- previous attempt. Null without login, for unpublished exercises, an unknown part or during an
-- exam. The same grouping is implemented in TS as revealUnits (supabase/functions/_shared/hint.ts).
create function public.reveal_solution_step(
  p_exercise_id uuid, p_step integer, p_part_index integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_part smallint := p_part_index::smallint;
  v_solution jsonb;
  v_steps jsonb;
  v_target integer;
  v_start integer;
  v_last integer;
  v_last_attempt timestamptz;
begin
  if v_uid is null or p_step is null or p_step < 0
     or private.in_open_exam(v_uid, p_exercise_id)
     or not exists (
       select 1 from public.exercises e
       where e.id = p_exercise_id and e.status = 'published'
         and (v_part is null) = (e.type <> 'multipart')
     ) then
    return null;
  end if;

  v_solution := private.solution_of(p_exercise_id, v_part);
  v_steps := v_solution -> 'steps';
  v_last := private.last_revealable_step(v_steps);
  if v_last is null or p_step >= jsonb_array_length(v_steps) then
    return null;
  end if;

  -- first revealable step at or after p_step (trailing notes belong to the last one)
  select min(t.ord - 1)::int into v_target
  from jsonb_array_elements(v_steps) with ordinality as t(step, ord)
  where t.ord - 1 >= p_step and (t.step ? 'math' or t.step ? 'text');
  v_target := coalesce(v_target, v_last);

  -- the unit starts after the previous revealable step
  select coalesce(max(t.ord - 1)::int + 1, 0) into v_start
  from jsonb_array_elements(v_steps) with ordinality as t(step, ord)
  where t.ord - 1 < v_target and (t.step ? 'math' or t.step ? 'text');

  select max(a.created_at) into v_last_attempt
  from public.attempts a
  where a.user_id = v_uid and a.exercise_id = p_exercise_id
    and a.part_index is not distinct from v_part;

  if not exists (
    select 1 from public.hint_usage h
    where h.user_id = v_uid and h.exercise_id = p_exercise_id
      and h.part_index is not distinct from v_part
      and h.kind = 'step' and h.hint_index = v_target
      and h.used_at > coalesce(v_last_attempt, '-infinity'::timestamptz)
  ) then
    insert into public.hint_usage (user_id, exercise_id, hint_index, part_index, kind)
    values (v_uid, p_exercise_id, v_target, v_part, 'step');
  end if;

  return jsonb_build_object(
    'index', v_target,
    'steps', (
      select jsonb_agg(t.step order by t.ord)
      from jsonb_array_elements(v_steps) with ordinality as t(step, ord)
      where t.ord - 1 between v_start and (case when v_target = v_last then jsonb_array_length(v_steps) - 1 else v_target end)
    ),
    'last', v_target = v_last
  ) || case when v_target = v_last then jsonb_build_object('result', v_solution -> 'result')
            else '{}'::jsonb end;
end;
$$;

revoke execute on function public.reveal_solution_step(uuid, integer, integer) from public, anon;
grant execute on function public.reveal_solution_step(uuid, integer, integer) to authenticated;
