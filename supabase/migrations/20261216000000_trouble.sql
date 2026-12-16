-- Trouble spots: the learner moves of a line the learner keeps getting wrong, as
-- { "at": iso, "spots": { "<ply>": { "uci", "san", "misses", "clean", "at" } } }. Null until the
-- first miss. Once every spot is resolved it stays as { "at", "spots": {} } so syncing between
-- devices can't bring a resolved spot back (mergeProgress in apps/web/lib/progress.ts keeps the
-- side with the later "at"). Lives on line_progress, so its own-rows-only RLS policies cover it.
alter table public.line_progress
    add column trouble jsonb
    check (trouble is null or jsonb_typeof(trouble) = 'object');
