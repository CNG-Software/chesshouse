-- Learner progress, one row per user and lesson line, plus one row per user for account-wide
-- state. Mirrors ProgressState in apps/web/lib/progress.ts: the browser keeps a local copy and
-- syncs it here when signed in (docs/decisions/auth-accounts.md).
--
-- Security: RLS on every table; a user can only see and change their own rows. No service role
-- is used anywhere, and anonymous visitors get nothing.

create table public.line_progress (
    user_id uuid not null references auth.users (id) on delete cascade,
    line_key text not null check (char_length(line_key) between 3 and 200),
    learned_at timestamptz,
    card jsonb, -- the FSRS card, null until the first drill
    last_drill jsonb,
    updated_at timestamptz not null default now(),
    primary key (user_id, line_key)
);

alter table public.line_progress enable row level security;

create policy line_progress_select on public.line_progress
    for select to authenticated using (user_id = (select auth.uid()));
create policy line_progress_insert on public.line_progress
    for insert to authenticated with check (user_id = (select auth.uid()));
create policy line_progress_update on public.line_progress
    for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy line_progress_delete on public.line_progress
    for delete to authenticated using (user_id = (select auth.uid()));

create table public.learner (
    user_id uuid primary key references auth.users (id) on delete cascade,
    last_opened jsonb, -- { slug, at }
    updated_at timestamptz not null default now()
);

alter table public.learner enable row level security;

create policy learner_select on public.learner
    for select to authenticated using (user_id = (select auth.uid()));
create policy learner_insert on public.learner
    for insert to authenticated with check (user_id = (select auth.uid()));
create policy learner_update on public.learner
    for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy learner_delete on public.learner
    for delete to authenticated using (user_id = (select auth.uid()));

-- Table privileges: only signed-in users; RLS then narrows to their own rows.
revoke all on public.line_progress, public.learner from anon;
grant select, insert, update, delete on public.line_progress, public.learner to authenticated;
