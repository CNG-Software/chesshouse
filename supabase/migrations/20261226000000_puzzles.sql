-- Opening puzzles the learner has tried, one row per user and puzzle. Mirrors PuzzleMark in
-- apps/web/lib/progress.ts. A table of its own rather than jsonb on public.learner: that row is
-- written whole, so a stale device would overwrite another device's puzzles.
--
-- Security: RLS, own rows only, as in 20261210000000_progress.sql.

create table public.puzzle_progress (
    user_id uuid not null references auth.users (id) on delete cascade,
    puzzle_id text not null check (char_length(puzzle_id) between 1 and 40),
    slug text not null check (char_length(slug) between 1 and 200),
    solved boolean not null,
    step smallint not null check (step between 0 and 2),
    due timestamptz, -- when a missed puzzle comes back; set exactly when step isn't 0
    at timestamptz not null, -- the last recorded try
    updated_at timestamptz not null default now(),
    primary key (user_id, puzzle_id),
    check ((due is null) = (step = 0))
);

alter table public.puzzle_progress enable row level security;

create policy puzzle_progress_select on public.puzzle_progress
    for select to authenticated using (user_id = (select auth.uid()));
create policy puzzle_progress_insert on public.puzzle_progress
    for insert to authenticated with check (user_id = (select auth.uid()));
create policy puzzle_progress_update on public.puzzle_progress
    for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy puzzle_progress_delete on public.puzzle_progress
    for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.puzzle_progress from anon;
grant select, insert, update, delete on public.puzzle_progress to authenticated;
