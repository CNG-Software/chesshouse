// Proves the money rules against a real Postgres, inside one transaction that is ROLLED BACK.
//
//   SUPABASE_DB_URL set -> runs against that database (local `supabase start`, or CI).
//   unset               -> applies supabase/migrations to an in-memory PGlite with Supabase's
//                          auth schema + roles stubbed. REQUIRE_DB=1 forbids this fallback.
//
// Any migration that touches money MUST add cases here (CLAUDE.md, self-heal rule 6).
import { readdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
        nullif(current_setting('request.jwt.claim.sub', true), ''),
        (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;
`;

async function connect() {
    const url = process.env.SUPABASE_DB_URL;
    if (url) {
        const { default: pg } = await import("pg");
        const client = new pg.Client({ connectionString: url });
        await client.connect();
        return {
            label: "postgres (SUPABASE_DB_URL)",
            query: async (sql, params) => (await client.query(sql, params)).rows,
            close: () => client.end(),
        };
    }
    if (process.env.REQUIRE_DB) {
        console.error("check-ledger-invariants: REQUIRE_DB is set but SUPABASE_DB_URL is not");
        process.exit(1);
    }
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite();
    await db.exec(SUPABASE_STUB);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of readdirSync(dir)
        .filter((f) => f.endsWith(".sql"))
        .sort()) {
        await db.exec(readFileSync(new URL(file, dir), "utf8"));
    }
    return {
        label: "PGlite (in-memory, Supabase stubbed)",
        query: async (sql, params) => (await db.query(sql, params)).rows,
        close: () => db.close(),
    };
}

const db = await connect();
const q = db.query;
let passed = 0;
const failures = [];

function check(label, ok, detail = "") {
    if (ok) passed++;
    else failures.push(`${label}${detail ? `: ${detail}` : ""}`);
}

async function expectError(label, sql, params, pattern) {
    await q("savepoint t");
    try {
        await q(sql, params);
    } catch (e) {
        await q("rollback to savepoint t");
        check(label, !pattern || pattern.test(e.message), `wrong error: ${e.message}`);
        return;
    }
    await q("rollback to savepoint t");
    check(label, false, "expected an error, call succeeded");
}

// Run `fn` as a signed-in client (role authenticated, auth.uid() = userId), then restore.
async function asUser(userId, fn) {
    await q("savepoint u");
    await q("select set_config('role', 'authenticated', true)");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId })]);
    try {
        return await fn();
    } finally {
        await q("rollback to savepoint u");
    }
}

// Deferred constraint triggers (balanced transactions) normally fire at COMMIT, which this
// test never reaches. Force them now.
async function flushDeferred() {
    await q("set constraints all immediate");
    await q("set constraints all deferred");
}

const wallet = async (user) =>
    Number(
        (
            await q(
                "select balance_cents from ledger_accounts where kind='wallet' and owner_id=$1",
                [user],
            )
        )[0].balance_cents,
    );
const house = async () =>
    Number(
        (await q("select balance_cents from ledger_accounts where kind='house'"))[0].balance_cents,
    );
const escrow = async (match) =>
    Number(
        (
            await q(
                "select balance_cents from ledger_accounts where kind='escrow' and match_id=$1",
                [match],
            )
        )[0].balance_cents,
    );
const status = async (match) =>
    (await q("select status from matches where id=$1", [match]))[0].status;

const deposit = (u, cents, key) => q("select record_deposit($1, $2, $3)", [u, cents, key]);
const create = async (u, fee, prize, key) =>
    (await q("select create_match($1, $2, $3, '5+3', $4) as id", [u, fee, prize, key]))[0].id;
const join = (m, u, key) => q("select join_match($1, $2, $3)", [m, u, key]);
const settle = (m, winner, hold, key) =>
    q("select settle_match($1, $2, 'checkmate', $3, $4)", [m, winner, hold, key]);
const refund = (m, key) => q("select refund_match($1, 'aborted', $2)", [m, key]);

await q("begin");
try {
    const [A, B, C] = [randomUUID(), randomUUID(), randomUUID()];
    for (const id of [A, B, C]) {
        await q("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@test.invalid`]);
    }
    check(
        "signup creates a profile",
        (await q("select 1 from profiles where id=$1", [A])).length === 1,
    );
    check("signup creates an empty wallet", (await wallet(A)) === 0);

    // Deposits + idempotency
    await deposit(A, 5000, `t:dep:A:${A}`);
    await deposit(A, 5000, `t:dep:A:${A}`);
    check("deposit replay is a no-op", (await wallet(A)) === 5000, `A=${await wallet(A)}`);
    await deposit(B, 5000, `t:dep:B:${B}`);
    await expectError("deposit must be positive", "select record_deposit($1, 0, $2)", [
        A,
        `t:z:${A}`,
    ]);

    const houseStart = await house();

    // Win: $20 + $20 in, $35 prize, $5 rake
    const m1 = await create(A, 2000, 3500, `t:c1:${A}`);
    const m1again = await create(A, 2000, 3500, `t:c1:${A}`);
    check("create_match replay returns the same match", m1 === m1again);
    check("creator fee charged once", (await wallet(A)) === 3000, `A=${await wallet(A)}`);
    await join(m1, B, `t:j1:${B}`);
    await join(m1, B, `t:j1:${B}`);
    check("join replay is a no-op", (await wallet(B)) === 3000, `B=${await wallet(B)}`);
    check("joined match is ready", (await status(m1)) === "ready");
    check("escrow holds both fees", (await escrow(m1)) === 4000);
    await expectError(
        "third player cannot join",
        "select join_match($1, $2, $3)",
        [m1, C, `t:j1c:${C}`],
        /match_not_open/,
    );
    await expectError(
        "idempotency key reuse across operations is rejected",
        "select join_match($1, $2, $3)",
        [m1, C, `t:dep:A:${A}`],
        /idempotency_key_reused/,
    );

    await settle(m1, A, false, `t:s1:${m1}`);
    await settle(m1, A, false, `t:s1:${m1}`);
    await flushDeferred();
    check("winner receives the prize once", (await wallet(A)) === 6500, `A=${await wallet(A)}`);
    check("loser keeps the rest", (await wallet(B)) === 3000);
    check(
        "house receives the rake",
        (await house()) - houseStart === 500,
        `rake=${(await house()) - houseStart}`,
    );
    check("escrow empty after settlement", (await escrow(m1)) === 0);
    check("settled match is finished", (await status(m1)) === "finished");
    await expectError(
        "finished match cannot be refunded",
        "select refund_match($1, 'x', $2)",
        [m1, `t:r1:${m1}`],
        /not_refundable/,
    );
    await expectError("non-player cannot win", "select settle_match($1, $2, 'x', false, $3)", [
        m1,
        C,
        `t:s1c:${m1}`,
    ]);

    // Abort refunds both fees, no rake
    const m2 = await create(A, 1000, 1800, `t:c2:${A}`);
    await join(m2, B, `t:j2:${B}`);
    await refund(m2, `t:r2:${m2}`);
    await refund(m2, `t:r2:${m2}`);
    check("refund returns creator fee", (await wallet(A)) === 6500);
    check("refund returns opponent fee", (await wallet(B)) === 3000);
    check("refunded match is aborted", (await status(m2)) === "aborted");

    // Unjoined match refund (creator only)
    const m2b = await create(A, 1000, 1800, `t:c2b:${A}`);
    await refund(m2b, `t:r2b:${m2b}`);
    check("open match refund returns creator fee", (await wallet(A)) === 6500);

    // Draw refunds both fees in full (provisional policy)
    const m3 = await create(A, 1000, 1800, `t:c3:${A}`);
    await join(m3, B, `t:j3:${B}`);
    await settle(m3, null, false, `t:s3:${m3}`);
    check("draw refunds both", (await wallet(A)) === 6500 && (await wallet(B)) === 3000);
    check("draw takes no rake", (await house()) - houseStart === 500);

    // Anti-cheat hold keeps money in escrow until release
    const m4 = await create(A, 1000, 1800, `t:c4:${A}`);
    await join(m4, B, `t:j4:${B}`);
    await settle(m4, B, true, `t:s4h:${m4}`);
    check("held match status", (await status(m4)) === "held");
    check("held money stays in escrow", (await escrow(m4)) === 2000);
    check("held winner not paid yet", (await wallet(B)) === 2000, `B=${await wallet(B)}`);
    await settle(m4, B, false, `t:s4:${m4}`);
    check("released hold pays winner", (await wallet(B)) === 3800, `B=${await wallet(B)}`);

    // Guards
    await expectError(
        "insufficient funds",
        "select create_match($1, 1000, 1800, '5+3', $2)",
        [C, `t:c5:${C}`],
        /insufficient_funds/,
    );
    await expectError(
        "prize cannot exceed the pot",
        "select create_match($1, 1000, 2001, '5+3', $2)",
        [A, `t:c6:${A}`],
        /prize_within_pot/,
    );
    await expectError(
        "ledger entries are append-only",
        "update ledger_entries set amount_cents = 1",
        [],
        /append-only/,
    );
    await expectError(
        "ledger entries cannot be deleted",
        "delete from ledger_entries",
        [],
        /append-only/,
    );

    // Global invariants
    await flushDeferred();
    const [sum] = await q(
        "select coalesce(sum(balance_cents), 0)::bigint as total from ledger_accounts",
    );
    check("all balances sum to zero", Number(sum.total) === 0, `total=${sum.total}`);
    const drift = await q(`
        select a.id from ledger_accounts a
        left join ledger_entries e on e.account_id = a.id
        group by a.id, a.balance_cents
        having a.balance_cents <> coalesce(sum(e.amount_cents), 0)`);
    check(
        "cached balance equals sum of entries",
        drift.length === 0,
        `${drift.length} accounts drifted`,
    );
    const unbalanced = await q(`
        select transaction_id from ledger_entries group by transaction_id having sum(amount_cents) <> 0`);
    check("every transaction balances", unbalanced.length === 0);

    // Client access (RLS + privileges)
    await asUser(A, async () => {
        const accounts = await q("select owner_id from ledger_accounts");
        check(
            "client sees only own wallet",
            accounts.length === 1 && accounts[0].owner_id === A,
            `saw ${accounts.length}`,
        );
        const entries = await q("select account_id from ledger_entries");
        check("client sees own ledger entries", entries.length > 0);
        const matches = await q("select id from matches");
        check("client can read matches (lobby)", matches.length > 0);
    });
    const clientWrites = [
        [
            "insert ledger entry",
            "insert into ledger_entries (transaction_id, account_id, amount_cents) select transaction_id, account_id, 100 from ledger_entries limit 1",
        ],
        ["update wallet balance", "update ledger_accounts set balance_cents = 999999"],
        [
            "insert match",
            `insert into matches (creator_id, entry_fee_cents, prize_cents, time_control) values ('${A}', 100, 100, '1+0')`,
        ],
        ["call settle_match", `select settle_match('${m1}', '${A}', 'x', false, 'evil')`],
        ["call record_deposit", `select record_deposit('${A}', 100000, 'evil')`],
        ["call internal _ledger_post", "select _ledger_post('deposit', 'evil', null, '[]'::jsonb)"],
    ];
    for (const [label, sql] of clientWrites) {
        await asUser(A, () => expectError(`client cannot ${label}`, sql, []));
    }
    // RLS filters rather than errors: updating someone else's row silently touches 0 rows.
    await asUser(A, async () => {
        const hijacked = await q(
            `update profiles set username = 'hijack' where id = '${B}' returning id`,
        );
        check("client cannot change another profile", hijacked.length === 0);
        const own = await q(
            `update profiles set username = 'alice_1' where id = '${A}' returning id`,
        );
        check("client can set own username", own.length === 1);
    });
} finally {
    await q("rollback");
    await db.close();
}

if (failures.length) {
    console.error(
        `check-ledger-invariants [${db.label}]: ${failures.length} failed, ${passed} passed`,
    );
    for (const f of failures) console.error(`  x ${f}`);
    process.exit(1);
}
console.log(`check-ledger-invariants [${db.label}]: ok (${passed} checks)`);
