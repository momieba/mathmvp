-- Student model input (docs/specs/2026-11-25-skill-modell-und-wiederholung.md, stage 5).
-- The model (Elo per skill) is computed in the app (src/features/skills/model.ts); this view only
-- delivers the raw evidence: the last 40 events per skill of the signed-in user.
-- security_invoker: the RLS policy of skill_events ("owner can read") applies, the explicit
-- user filter additionally keeps the window function small.

create view public.my_skill_events
with (security_invoker = true)
as
select skill_id, subtopic_id, outcome, weight, difficulty, created_at
from (
  select
    e.skill_id, e.subtopic_id, e.outcome, e.weight, e.difficulty, e.created_at,
    row_number() over (
      partition by e.skill_id, e.subtopic_id order by e.created_at desc, e.id desc
    ) as rn
  from public.skill_events e
  where e.user_id = (select auth.uid())
) ranked
where rn <= 40;

revoke all on public.my_skill_events from anon;
grant select on public.my_skill_events to authenticated;
