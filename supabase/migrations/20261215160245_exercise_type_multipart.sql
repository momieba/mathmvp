-- Exercises with sub-tasks a), b), c) … (docs/specs/2026-12-15-teilaufgaben.md, migration A).
-- Own file: a new enum value must not be used in the transaction that adds it. Tables, RPCs and
-- policies for sub-tasks follow in stage 2. Until then no multipart exercise can be imported
-- (content:import rejects it), and start_exam / submit_answer already filter on other types.
alter type public.exercise_type add value if not exists 'multipart';
