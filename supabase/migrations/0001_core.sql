-- 0001_core: profiles, the double-entry ledger, matches, moves, and the ONLY functions that move money.
--
-- Why it is shaped this way (see docs/decisions/money-ledger.md):
-- * Every money movement is one ledger_transactions row + entries that sum to 0 (double entry).
-- * Ledger rows are append-only; corrections are new reversing transactions.
-- * balance_cents is a cache maintained ONLY by _ledger_post; check-ledger-invariants proves it equals
--   the sum of entries.
-- * Money functions are SECURITY DEFINER, executable by service_role only, lock the match row first,
--   and are idempotent on a caller-supplied key. Clients can READ their own money, never write it.
-- * Draws refund both entry fees in full (provisional policy; open question in CLAUDE.md).

-- ============================================================================================
-- profiles
-- ============================================================================================

create table public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    username text unique check (username ~ '^[A-Za-z0-9_]{3,20}$'),
    created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy profiles_read on public.profiles
    for select to authenticated using (true);

create policy profiles_update_own on public.profiles
    for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

revoke all on public.profiles from anon;
revoke insert, update, delete, truncate on public.profiles from authenticated;
grant update (username) on public.profiles to authenticated;

-- ============================================================================================
-- ledger
-- ============================================================================================

create type public.ledger_account_kind as enum ('wallet', 'escrow', 'house', 'external');

create table public.ledger_accounts (
    id uuid primary key default gen_random_uuid(),
    kind public.ledger_account_kind not null,
    -- RESTRICT: a user with money history cannot be hard-deleted; closing an account is a process.
    owner_id uuid references public.profiles (id) on delete restrict,
    match_id uuid, -- FK added below, once matches exists
    balance_cents bigint not null default 0,
    created_at timestamptz not null default now(),
    constraint wallet_has_owner check ((kind = 'wallet') = (owner_id is not null)),
    constraint escrow_has_match check ((kind = 'escrow') = (match_id is not null)),
    -- 'external' is the outside world (processor); it goes negative as money comes in.
    constraint no_overdraft check (kind = 'external' or balance_cents >= 0)
);

create unique index ledger_one_wallet_per_user on public.ledger_accounts (owner_id)
    where kind = 'wallet';
create unique index ledger_one_escrow_per_match on public.ledger_accounts (match_id)
    where kind = 'escrow';
create unique index ledger_singletons on public.ledger_accounts (kind)
    where kind in ('house', 'external');

create table public.ledger_transactions (
    id uuid primary key default gen_random_uuid(),
    kind text not null
        check (kind in ('deposit', 'withdrawal', 'entry_fee', 'settlement', 'refund')),
    idempotency_key text not null unique,
    match_id uuid,
    created_at timestamptz not null default now()
);

create table public.ledger_entries (
    id bigint generated always as identity primary key,
    transaction_id uuid not null references public.ledger_transactions (id),
    account_id uuid not null references public.ledger_accounts (id),
    amount_cents bigint not null check (amount_cents <> 0),
    created_at timestamptz not null default now()
);

create index ledger_entries_account on public.ledger_entries (account_id);
create index ledger_entries_transaction on public.ledger_entries (transaction_id);

-- Every transaction's entries sum to 0, checked at COMMIT (entries are inserted one by one).
create function public._ledger_assert_balanced() returns trigger
language plpgsql set search_path = '' as $$
begin
    if (select sum(amount_cents) from public.ledger_entries
        where transaction_id = new.transaction_id) <> 0 then
        raise exception 'ledger transaction % is unbalanced', new.transaction_id;
    end if;
    return null;
end $$;

create constraint trigger ledger_balanced
    after insert on public.ledger_entries
    deferrable initially deferred
    for each row execute function public._ledger_assert_balanced();

-- Append-only: history is never edited or deleted.
create function public._append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
    raise exception '% is append-only', tg_table_name;
end $$;

create trigger ledger_entries_append_only
    before update or delete on public.ledger_entries
    for each row execute function public._append_only();
create trigger ledger_transactions_append_only
    before update or delete on public.ledger_transactions
    for each row execute function public._append_only();

alter table public.ledger_accounts enable row level security;
alter table public.ledger_transactions enable row level security;
alter table public.ledger_entries enable row level security;

create policy ledger_accounts_read_own on public.ledger_accounts
    for select to authenticated using (owner_id = auth.uid());

create policy ledger_entries_read_own on public.ledger_entries
    for select to authenticated using (
        exists (select 1 from public.ledger_accounts a
                where a.id = ledger_entries.account_id and a.owner_id = auth.uid())
    );

-- Qualify the outer column: a bare `id` inside the subquery would bind to ledger_entries.id.
create policy ledger_transactions_read_own on public.ledger_transactions
    for select to authenticated using (
        exists (select 1 from public.ledger_entries e
                join public.ledger_accounts a on a.id = e.account_id
                where e.transaction_id = ledger_transactions.id and a.owner_id = auth.uid())
    );

-- Belt and braces on top of RLS: clients get no write privilege on money tables at all.
revoke all on public.ledger_accounts, public.ledger_transactions, public.ledger_entries from anon;
revoke insert, update, delete, truncate
    on public.ledger_accounts, public.ledger_transactions, public.ledger_entries
    from authenticated;

insert into public.ledger_accounts (kind) values ('house'), ('external');

-- ============================================================================================
-- matches + moves
-- ============================================================================================

create type public.match_status as enum ('open', 'ready', 'active', 'held', 'finished', 'aborted');

create table public.matches (
    id uuid primary key default gen_random_uuid(),
    creator_id uuid not null references public.profiles (id),
    opponent_id uuid references public.profiles (id),
    entry_fee_cents bigint not null check (entry_fee_cents > 0),
    -- Announced before the game and never changed. Rake = 2 * fee - prize, computed at settlement.
    prize_cents bigint not null check (prize_cents > 0),
    time_control text not null check (time_control ~ '^[0-9]+\+[0-9]+$'), -- minutes+increment
    status public.match_status not null default 'open',
    white_id uuid references public.profiles (id),
    black_id uuid references public.profiles (id),
    winner_id uuid references public.profiles (id),
    end_reason text,
    created_at timestamptz not null default now(),
    started_at timestamptz,
    ended_at timestamptz,
    constraint prize_within_pot check (prize_cents <= 2 * entry_fee_cents),
    constraint distinct_players check (opponent_id is null or opponent_id <> creator_id),
    constraint winner_is_player check (winner_id is null or winner_id in (creator_id, opponent_id))
);

create index matches_open on public.matches (created_at) where status = 'open';

alter table public.ledger_accounts
    add constraint ledger_accounts_match_fk foreign key (match_id) references public.matches (id);
alter table public.ledger_transactions
    add constraint ledger_transactions_match_fk foreign key (match_id) references public.matches (id);

create table public.moves (
    match_id uuid not null references public.matches (id),
    ply int not null check (ply >= 1),
    san text not null,
    uci text not null,
    fen_after text not null,
    white_ms int not null,
    black_ms int not null,
    created_at timestamptz not null default now(),
    primary key (match_id, ply)
);

create trigger moves_append_only
    before update or delete on public.moves
    for each row execute function public._append_only();

alter table public.matches enable row level security;
alter table public.moves enable row level security;

-- Lobby + spectating: any signed-in user can see matches and moves. Writes: game server only.
create policy matches_read on public.matches for select to authenticated using (true);
create policy moves_read on public.moves for select to authenticated using (true);

revoke all on public.matches, public.moves from anon;
revoke insert, update, delete, truncate on public.matches, public.moves from authenticated;

-- ============================================================================================
-- internal helpers (service_role / definer only)
-- ============================================================================================

-- New auth user -> profile + wallet.
create function public._on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    insert into public.profiles (id) values (new.id);
    insert into public.ledger_accounts (kind, owner_id) values ('wallet', new.id);
    return new;
end $$;

create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public._on_auth_user_created();

create function public._wallet_of(p_user uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid;
begin
    select id into v_id from public.ledger_accounts where kind = 'wallet' and owner_id = p_user;
    if v_id is null then raise exception 'no_wallet for user %', p_user; end if;
    return v_id;
end $$;

create function public._singleton(p_kind public.ledger_account_kind) returns uuid
language sql stable security definer set search_path = '' as $$
    select id from public.ledger_accounts where kind = p_kind;
$$;

create function public._escrow_of(p_match uuid) returns uuid
language sql stable security definer set search_path = '' as $$
    select id from public.ledger_accounts where kind = 'escrow' and match_id = p_match;
$$;

-- True if this key already ran (caller must return early). A key reused for a DIFFERENT
-- operation is a bug, never a silent no-op.
create function public._idempotent_replay(p_key text, p_kind text, p_match uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v record;
begin
    if p_key is null or length(p_key) = 0 then raise exception 'idempotency_key required'; end if;
    select kind, match_id into v from public.ledger_transactions where idempotency_key = p_key;
    if not found then return false; end if;
    if v.kind <> p_kind or v.match_id is distinct from p_match then
        raise exception 'idempotency_key_reused: % already used for % on %', p_key, v.kind, v.match_id;
    end if;
    return true;
end $$;

-- THE only writer of ledger rows and balances. p_legs: [{"account": uuid, "amount": bigint}, ...]
create function public._ledger_post(p_kind text, p_key text, p_match uuid, p_legs jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    v_tx uuid;
    v_leg record;
    v_acct record;
begin
    if (select coalesce(sum((l ->> 'amount')::bigint), 0)
        from jsonb_array_elements(p_legs) l) <> 0 then
        raise exception 'unbalanced transaction legs: %', p_legs;
    end if;

    insert into public.ledger_transactions (kind, idempotency_key, match_id)
    values (p_kind, p_key, p_match)
    returning id into v_tx;

    -- Lock every touched account in id order (consistent order = no deadlocks).
    perform 1 from public.ledger_accounts
    where id in (select (l ->> 'account')::uuid from jsonb_array_elements(p_legs) l)
    order by id
    for update;

    for v_leg in
        select (l ->> 'account')::uuid as account, (l ->> 'amount')::bigint as amount
        from jsonb_array_elements(p_legs) l
    loop
        continue when v_leg.amount = 0;
        select kind, balance_cents into v_acct from public.ledger_accounts where id = v_leg.account;
        if not found then raise exception 'unknown ledger account %', v_leg.account; end if;
        if v_acct.kind <> 'external' and v_acct.balance_cents + v_leg.amount < 0 then
            raise exception 'insufficient_funds';
        end if;
        insert into public.ledger_entries (transaction_id, account_id, amount_cents)
        values (v_tx, v_leg.account, v_leg.amount);
        update public.ledger_accounts
        set balance_cents = balance_cents + v_leg.amount
        where id = v_leg.account;
    end loop;

    return v_tx;
end $$;

-- ============================================================================================
-- public money functions (service_role only)
-- ============================================================================================

-- Called by the payment processor webhook once the processor confirms the funds.
create function public.record_deposit(p_user uuid, p_amount_cents bigint, p_idempotency_key text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_wallet uuid := public._wallet_of(p_user);
begin
    if p_amount_cents <= 0 then raise exception 'deposit must be positive'; end if;
    perform 1 from public.ledger_accounts where id = v_wallet for update;
    if public._idempotent_replay(p_idempotency_key, 'deposit', null) then return; end if;
    perform public._ledger_post('deposit', p_idempotency_key, null, jsonb_build_array(
        jsonb_build_object('account', public._singleton('external'), 'amount', -p_amount_cents),
        jsonb_build_object('account', v_wallet, 'amount', p_amount_cents)
    ));
end $$;

-- Creates a match with its announced prize, and charges the creator's entry fee into escrow.
-- TODO(Phase 3): geolocation + eligibility gate goes here, server-side.
create function public.create_match(
    p_creator uuid,
    p_entry_fee_cents bigint,
    p_prize_cents bigint,
    p_time_control text,
    p_idempotency_key text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    v_match uuid;
    v_escrow uuid;
begin
    -- Serialize on the creator's wallet so a concurrent replay waits, then sees the first result.
    perform 1 from public.ledger_accounts where id = public._wallet_of(p_creator) for update;
    select match_id into v_match from public.ledger_transactions
    where idempotency_key = p_idempotency_key;
    if found then
        -- Replay: return the match the first call created (raises if the key was used elsewhere).
        perform public._idempotent_replay(p_idempotency_key, 'entry_fee', v_match);
        return v_match;
    end if;

    insert into public.matches (creator_id, entry_fee_cents, prize_cents, time_control)
    values (p_creator, p_entry_fee_cents, p_prize_cents, p_time_control)
    returning id into v_match;

    insert into public.ledger_accounts (kind, match_id) values ('escrow', v_match)
    returning id into v_escrow;

    perform public._ledger_post('entry_fee', p_idempotency_key, v_match, jsonb_build_array(
        jsonb_build_object('account', public._wallet_of(p_creator), 'amount', -p_entry_fee_cents),
        jsonb_build_object('account', v_escrow, 'amount', p_entry_fee_cents)
    ));
    return v_match;
end $$;

-- The second player accepts the announced terms and pays their entry fee into escrow.
-- TODO(Phase 3): geolocation + eligibility gate goes here, server-side.
create function public.join_match(p_match_id uuid, p_player uuid, p_idempotency_key text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_m public.matches;
begin
    select * into v_m from public.matches where id = p_match_id for update;
    if not found then raise exception 'match_not_found'; end if;
    if public._idempotent_replay(p_idempotency_key, 'entry_fee', p_match_id) then return; end if;
    if v_m.status <> 'open' then raise exception 'match_not_open'; end if;
    if v_m.creator_id = p_player then raise exception 'cannot_join_own_match'; end if;

    update public.matches set opponent_id = p_player, status = 'ready' where id = p_match_id;

    perform public._ledger_post('entry_fee', p_idempotency_key, p_match_id, jsonb_build_array(
        jsonb_build_object('account', public._wallet_of(p_player), 'amount', -v_m.entry_fee_cents),
        jsonb_build_object('account', public._escrow_of(p_match_id), 'amount', v_m.entry_fee_cents)
    ));
end $$;

-- Called by the game server (apps/game/src/settle.ts) when a game ends.
--   p_winner_id null  -> draw: both entry fees refunded in full.
--   p_hold true       -> anti-cheat hold: result recorded, money STAYS in escrow (status 'held').
--                        A later call with p_hold false (after review) pays out.
-- The idempotency key guards the money movement; a hold moves no money and is naturally idempotent.
create function public.settle_match(
    p_match_id uuid,
    p_winner_id uuid,
    p_end_reason text,
    p_hold boolean,
    p_idempotency_key text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_m public.matches;
    v_escrow uuid;
    v_pot bigint;
    v_legs jsonb;
begin
    select * into v_m from public.matches where id = p_match_id for update;
    if not found then raise exception 'match_not_found'; end if;
    if public._idempotent_replay(p_idempotency_key, 'settlement', p_match_id) then return; end if;
    if v_m.status not in ('ready', 'active', 'held') then
        raise exception 'match_not_settleable (status %)', v_m.status;
    end if;
    if p_winner_id is not null and p_winner_id not in (v_m.creator_id, v_m.opponent_id) then
        raise exception 'winner_not_a_player';
    end if;

    if p_hold then
        update public.matches
        set status = 'held', winner_id = p_winner_id, end_reason = p_end_reason,
            ended_at = coalesce(ended_at, now())
        where id = p_match_id;
        return;
    end if;

    v_escrow := public._escrow_of(p_match_id);
    select balance_cents into v_pot from public.ledger_accounts where id = v_escrow for update;
    if v_pot <> 2 * v_m.entry_fee_cents then
        raise exception 'escrow_mismatch: % in escrow, expected %', v_pot, 2 * v_m.entry_fee_cents;
    end if;

    if p_winner_id is null then
        v_legs := jsonb_build_array(
            jsonb_build_object('account', v_escrow, 'amount', -v_pot),
            jsonb_build_object('account', public._wallet_of(v_m.creator_id),
                               'amount', v_m.entry_fee_cents),
            jsonb_build_object('account', public._wallet_of(v_m.opponent_id),
                               'amount', v_m.entry_fee_cents)
        );
    else
        v_legs := jsonb_build_array(
            jsonb_build_object('account', v_escrow, 'amount', -v_pot),
            jsonb_build_object('account', public._wallet_of(p_winner_id),
                               'amount', v_m.prize_cents),
            jsonb_build_object('account', public._singleton('house'),
                               'amount', v_pot - v_m.prize_cents)
        );
    end if;

    perform public._ledger_post('settlement', p_idempotency_key, p_match_id, v_legs);

    update public.matches
    set status = 'finished', winner_id = p_winner_id, end_reason = p_end_reason,
        ended_at = coalesce(ended_at, now())
    where id = p_match_id;
end $$;

-- Abort: every entry fee paid so far goes back. No rake.
create function public.refund_match(p_match_id uuid, p_reason text, p_idempotency_key text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_m public.matches;
    v_escrow uuid;
    v_pot bigint;
    v_legs jsonb;
begin
    select * into v_m from public.matches where id = p_match_id for update;
    if not found then raise exception 'match_not_found'; end if;
    if public._idempotent_replay(p_idempotency_key, 'refund', p_match_id) then return; end if;
    if v_m.status not in ('open', 'ready', 'active', 'held') then
        raise exception 'match_not_refundable (status %)', v_m.status;
    end if;

    v_escrow := public._escrow_of(p_match_id);
    select balance_cents into v_pot from public.ledger_accounts where id = v_escrow for update;

    v_legs := jsonb_build_array(
        jsonb_build_object('account', v_escrow, 'amount', -v_pot),
        jsonb_build_object('account', public._wallet_of(v_m.creator_id),
                           'amount', v_m.entry_fee_cents)
    );
    if v_m.opponent_id is not null then
        v_legs := v_legs || jsonb_build_array(jsonb_build_object(
            'account', public._wallet_of(v_m.opponent_id), 'amount', v_m.entry_fee_cents));
    end if;

    perform public._ledger_post('refund', p_idempotency_key, p_match_id, v_legs);

    update public.matches
    set status = 'aborted', end_reason = p_reason, ended_at = coalesce(ended_at, now())
    where id = p_match_id;
end $$;

-- ============================================================================================
-- function privileges: service_role only. Supabase grants EXECUTE to anon/authenticated by
-- default, so every function is revoked explicitly.
-- ============================================================================================

revoke all on function
    public._ledger_assert_balanced(),
    public._append_only(),
    public._on_auth_user_created(),
    public._wallet_of(uuid),
    public._singleton(public.ledger_account_kind),
    public._escrow_of(uuid),
    public._idempotent_replay(text, text, uuid),
    public._ledger_post(text, text, uuid, jsonb),
    public.record_deposit(uuid, bigint, text),
    public.create_match(uuid, bigint, bigint, text, text),
    public.join_match(uuid, uuid, text),
    public.settle_match(uuid, uuid, text, boolean, text),
    public.refund_match(uuid, text, text)
from public, anon, authenticated;

grant execute on function
    public.record_deposit(uuid, bigint, text),
    public.create_match(uuid, bigint, bigint, text, text),
    public.join_match(uuid, uuid, text),
    public.settle_match(uuid, uuid, text, boolean, text),
    public.refund_match(uuid, text, text)
to service_role;
