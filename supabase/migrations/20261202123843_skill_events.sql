-- Skill evidence (docs/specs/2026-11-25-skill-modell-und-wiederholung.md, stage 4).
-- Raw, append-only protocol "skill X was right/wrong at exercise Y"; the student model is computed
-- from it later (stage 5). Nothing here changes what students see or their practice score.
--   * skill_events      evidence rows, written only by SECURITY DEFINER functions / service role
--   * hint_usage        which hints were revealed (needed for the hint discount of the outcome)
--   * private.record_skill_evidence   blame assignment (assumptions documented in the function)
-- Personal learning data of (mostly minor) users: on delete cascade from auth.users (GDPR erasure).

-- skill_events --------------------------------------------------------------------------------
create type public.skill_event_source as enum ('practice', 'exam');

create table public.skill_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- exactly one of both: basis skill or topic skill (= subtopic)
  skill_id uuid references public.skills (id) on delete restrict,
  subtopic_id uuid references public.subtopics (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  -- null for exams (evidence is recorded at submission, answers are not attempts)
  attempt_id uuid references public.attempts (id) on delete set null,
  source public.skill_event_source not null,
  -- 0 = wrong … 1 = right, in between e.g. with hints used or a wrong step
  outcome numeric(4, 3) not null check (outcome between 0 and 1),
  -- how much this event counts (0 … 1)
  weight numeric(4, 3) not null check (weight > 0 and weight <= 1),
  -- difficulty of the exercise in the placement of the student's class
  difficulty public.difficulty,
  created_at timestamptz not null default now(),
  check (num_nonnulls(skill_id, subtopic_id) = 1)
);

create index skill_events_user_skill_idx on public.skill_events (user_id, skill_id, created_at desc)
  where skill_id is not null;
create index skill_events_user_subtopic_idx
  on public.skill_events (user_id, subtopic_id, created_at desc) where subtopic_id is not null;
create index skill_events_skill_idx on public.skill_events (skill_id);
create index skill_events_subtopic_idx on public.skill_events (subtopic_id);
create index skill_events_exercise_idx on public.skill_events (exercise_id);
create index skill_events_attempt_idx on public.skill_events (attempt_id) where attempt_id is not null;

alter table public.skill_events enable row level security;
revoke all on public.skill_events from anon, authenticated;
grant select on public.skill_events to authenticated;

-- Read-only for the owner; no insert/update/delete policy and no grant: only the definer functions
-- below and the service role write (append-only by convention).
create policy "skill_events: owner can read" on public.skill_events
  for select to authenticated using ((select auth.uid()) = user_id);

-- hint_usage ----------------------------------------------------------------------------------
create table public.hint_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  hint_index integer not null check (hint_index >= 0),
  used_at timestamptz not null default now()
);

create index hint_usage_user_exercise_idx on public.hint_usage (user_id, exercise_id, used_at desc);
create index hint_usage_exercise_idx on public.hint_usage (exercise_id);

alter table public.hint_usage enable row level security;
revoke all on public.hint_usage from anon, authenticated;
grant select on public.hint_usage to authenticated;

create policy "hint_usage: owner can read" on public.hint_usage
  for select to authenticated using ((select auth.uid()) = user_id);

-- get_hint: same result for the student as before, additionally protocols the revealed hint
-- (once per hint since the last attempt at this exercise; repeated clicks do not add rows).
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
  if v_uid is null then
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
        and h.used_at > coalesce(v_last_attempt, '-infinity'::timestamptz)
    ) then
      insert into public.hint_usage (user_id, exercise_id, hint_index)
      values (v_uid, p_exercise_id, p_index);
    end if;
  end if;

  return v_hint;
end;
$$;

-- Blame assignment ----------------------------------------------------------------------------
-- Writes the skill_events of ONE answered exercise. Callers (all SECURITY DEFINER / service role):
-- submit_answer, record_graded_skill_evidence (handwriting, practice), finalize_exam (exams).
--
-- Arguments
--   p_outcome       result of the answer: 1 right, 0 wrong, 0.5 = exam answer with correct result
--                   but a wrong step.
--   p_error_skills  slugs named for the wrong steps of a handwritten answer (basis skills, their
--                   parents or the subtopic of the exercise); null/empty = no breakdown (MC, number,
--                   or the model named nothing).
--
-- Assumptions (table in the plan, stage 4; tuning later from the collected data):
--   Fach-Skill (= subtopic of the exercise, always gets an event, weight 1 unless noted):
--     right                         outcome 1, minus the hint discount (practice only):
--                                   1 - 0.75 * h / H  (h = distinct hints revealed since the previous
--                                   attempt at this exercise, H = hints of the exercise)
--     wrong, no error skill         outcome 0, weight 1
--     wrong, error skill known      outcome 0 (weight 1) if an error is assigned to the subtopic
--                                   itself, otherwise outcome 0.5 with weight 0.5 (the fault lies
--                                   with a basis skill, the subtopic is only partly to blame)
--     exam, 0.5 points              outcome 0.5, weight 1
--   Tagged basis skills (weight = tag weight tw):
--     right                         same outcome as the Fach-Skill (hint discount included), weight tw
--     wrong, no error skill         outcome 0, weight 0.3 * tw (blame unclear)
--     wrong, error skill known      the named skill: outcome 0, weight 1; all other tagged skills:
--                                   outcome 1, weight 0.5 * tw (probably fine, but little evidence)
--     exam, 0.5 points              outcome 0.5, weight tw
--   Named error skill that is not tagged but exists in the catalog: event outcome 0, weight 1
--   (shows gaps in the tags). Names that are neither catalog skill nor the subtopic are ignored; if
--   nothing valid is left, it counts as "no error skill".
--   Exams: full weight, same rules (decision of the user); no hints there.
--   Unreadable handwriting never reaches this function (no attempt, no evidence).
create function private.record_skill_evidence(
  p_user_id uuid,
  p_exercise_id uuid,
  p_attempt_id uuid,
  p_source public.skill_event_source,
  p_outcome numeric,
  p_error_skills text[] default null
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

  -- hint discount: right answers in practice only
  if p_source = 'practice' and p_outcome >= 1 then
    select jsonb_array_length(s.hints) into v_total_hints
    from public.exercise_solutions s where s.exercise_id = p_exercise_id;
    if coalesce(v_total_hints, 0) > 0 then
      select max(a.created_at) into v_last_attempt
      from public.attempts a
      where a.user_id = p_user_id and a.exercise_id = p_exercise_id
        and a.id is distinct from p_attempt_id;
      select count(distinct h.hint_index) into v_used_hints
      from public.hint_usage h
      where h.user_id = p_user_id and h.exercise_id = p_exercise_id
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

  -- Fach-Skill (subtopic)
  if v_blame and not v_named_subtopic then
    v_subtopic_outcome := 0.5;
    v_subtopic_weight := 0.5;
  else
    v_subtopic_outcome := case when p_outcome >= 1 then v_credit else p_outcome end;
    v_subtopic_weight := 1;
  end if;
  insert into public.skill_events
    (user_id, subtopic_id, exercise_id, attempt_id, source, outcome, weight, difficulty)
  values
    (p_user_id, v_ex.subtopic_id, p_exercise_id, p_attempt_id, p_source,
     v_subtopic_outcome, v_subtopic_weight, v_difficulty);

  -- tagged basis skills
  insert into public.skill_events
    (user_id, skill_id, exercise_id, attempt_id, source, outcome, weight, difficulty)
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
    v_difficulty
  from public.exercise_skills t
  where t.exercise_id = p_exercise_id;

  -- named but not tagged (exists in the catalog): evidence anyway
  insert into public.skill_events
    (user_id, skill_id, exercise_id, attempt_id, source, outcome, weight, difficulty)
  select p_user_id, n.id, p_exercise_id, p_attempt_id, p_source, 0, 1, v_difficulty
  from unnest(v_named) as n(id)
  where not exists (
    select 1 from public.exercise_skills t
    where t.exercise_id = p_exercise_id and t.skill_id = n.id
  );
end;
$$;

revoke execute on function private.record_skill_evidence(
  uuid, uuid, uuid, public.skill_event_source, numeric, text[]
) from public, anon, authenticated;

-- Handwriting (Edge Function, service role): the function inserts the attempt itself and then
-- passes its id plus the error skills of the wrong steps. Practice only; exams are recorded at
-- submission. Idempotent per attempt.
create function public.record_graded_skill_evidence(p_attempt_id uuid, p_error_skills text[])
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
    case when v_attempt.correct then 1 else 0 end, p_error_skills
  );
end;
$$;

revoke execute on function public.record_graded_skill_evidence(uuid, text[])
  from public, anon, authenticated;
grant execute on function public.record_graded_skill_evidence(uuid, text[]) to service_role;

-- submit_answer: unchanged apart from the evidence, which is written in the same transaction ---
create or replace function public.submit_answer(p_exercise_id uuid, p_answer jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ex public.exercises;
  v_sol public.exercise_solutions;
  v_correct boolean;
  v_attempt_id uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into v_ex from public.exercises where id = p_exercise_id and status = 'published';
  if not found then
    raise exception 'exercise not found' using errcode = 'P0002';
  end if;
  select * into v_sol from public.exercise_solutions where exercise_id = p_exercise_id;

  v_correct := private.check_answer(v_ex.type, p_answer, v_sol.answer);

  insert into public.attempts (user_id, exercise_id, subtopic_id, correct, answer)
  values (v_uid, v_ex.id, v_ex.subtopic_id, v_correct, coalesce(p_answer, '{}'::jsonb))
  returning id into v_attempt_id;

  -- multiple choice / number: no working shown, so no error skill
  perform private.record_skill_evidence(
    v_uid, v_ex.id, v_attempt_id, 'practice', case when v_correct then 1 else 0 end, null
  );

  return jsonb_build_object(
    'correct', v_correct,
    'answer', v_sol.answer,
    'solution', v_sol.solution
  );
end;
$$;

-- Exams: evidence only at submission (nothing leaks before), once per session --------------------
create or replace function private.finalize_exam(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.exam_sessions;
  v_answer record;
begin
  update public.exam_sessions s
  set submitted_at = least(now(), s.deadline_at),
      points = coalesce(
        (select sum(a.points) from public.exam_answers a where a.session_id = s.id), 0
      )
  where s.id = p_session_id and s.submitted_at is null
  returning * into v_session;

  if not found then
    return; -- already submitted: evidence was written then
  end if;

  for v_answer in
    select a.exercise_id, a.points,
           -- error skills of the wrong steps of a handwritten answer (feedback.steps[].skill)
           (select array_agg(distinct st ->> 'skill')
            from jsonb_array_elements(
              case when jsonb_typeof(a.feedback -> 'steps') = 'array'
                   then a.feedback -> 'steps' else '[]'::jsonb end
            ) st
            where st ->> 'verdict' = 'incorrect' and st ->> 'skill' is not null) as error_skills
    from public.exam_answers a
    where a.session_id = p_session_id
  loop
    perform private.record_skill_evidence(
      v_session.user_id, v_answer.exercise_id, null, 'exam', v_answer.points, v_answer.error_skills
    );
  end loop;
end;
$$;
