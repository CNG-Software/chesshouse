-- "Your games": the learner's linked Chess.com account, as
-- { "username": string | null, "at": iso, "through": iso | null, "last": string | null }. Null
-- until the first link. An unlink is kept as username=null so syncing between devices can't bring
-- back an older link; "through" is the newest game whose holes were already added as trouble
-- spots, so no device adds them twice, and "last" remembers the most recent username through an
-- unlink (mergeProgress in apps/web/lib/progress.ts). No game is stored here. Lives on the learner
-- row, so the existing own-rows-only RLS policies on public.learner cover it.
alter table public.learner
    add column chesscom jsonb
    check (chesscom is null or jsonb_typeof(chesscom) = 'object');

-- The learner row is upserted whole, so a device that hasn't pulled lately could overwrite a newer
-- link with null or an older one, and a relink would then add the same holes again. This trigger
-- keeps mergeProgress's rule on the server: null never replaces a link, the later "at" wins
-- (a tie goes to the incoming row), and when both are the same account ("last", ignoring case)
-- "through" is the later of both. Timestamps compare as text in the "C" collation, like the JS
-- string comparison the clients use. Security invoker: it only reads OLD and NEW.
create function public.learner_keep_chesscom() returns trigger
    language plpgsql security invoker set search_path = ''
as $$
declare
    o jsonb := old.chesscom;
    n jsonb := new.chesscom;
    won jsonb;
    newest text;
begin
    if o is null then
        return new;
    end if;
    if n is null then
        new.chesscom := o;
        return new;
    end if;
    won := case
        when (n ->> 'at') collate "C" >= (o ->> 'at') collate "C" then n
        else o
    end;
    if (o ->> 'last') is not null and lower(o ->> 'last') = lower(n ->> 'last') then
        newest := greatest((o ->> 'through') collate "C", (n ->> 'through') collate "C");
        won := jsonb_set(won, '{through}', coalesce(to_jsonb(newest), 'null'::jsonb));
    end if;
    new.chesscom := won;
    return new;
end;
$$;

create trigger learner_keep_chesscom
    before update on public.learner
    for each row execute function public.learner_keep_chesscom();
