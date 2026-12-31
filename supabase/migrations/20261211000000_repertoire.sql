-- "My repertoire": the openings a learner starred, as { "<slug>": { "on": bool, "at": iso } }.
-- Removals are kept as on=false so syncing between devices can't resurrect an older star
-- (mergeProgress in apps/web/lib/progress.ts). Lives on the learner row, so the existing
-- own-rows-only RLS policies on public.learner cover it.
alter table public.learner
    add column repertoire jsonb not null default '{}'::jsonb
    check (jsonb_typeof(repertoire) = 'object');
