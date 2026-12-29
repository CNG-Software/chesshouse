// Gate for the database (docs/decisions/auth-accounts.md). Applies every migration in
// supabase/migrations to an in-memory Postgres (PGlite) with a stand-in for Supabase's `auth`
// schema and roles, then proves row-level security: a signed-in user reads and writes only
// their own rows, and anonymous visitors get nothing. It also checks statically that every
// public table enables RLS and has a policy, then breaks a copy of the SQL on purpose and
// confirms each breakage is caught, so the check can't quietly go blind.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const DIR = join(import.meta.dirname, "../supabase/migrations");
const migrations = readdirSync(DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(DIR, f), "utf8"));

// The parts of Supabase the migrations rely on: roles, auth.users, auth.uid().
const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
`;

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";

let failed = false;
const say = (ok: boolean, msg: string) => {
    if (!ok) failed = true;
    console.log(`${ok ? "  ok  " : "  FAIL"} ${msg}`);
};

function staticProblems(sql: string): string[] {
    const clean = sql.replace(/--.*$/gm, "");
    const tables = [...clean.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi)]
        .map((m) => m[1]!)
        .filter(Boolean);
    const problems: string[] = [];
    for (const t of tables) {
        if (
            !new RegExp(
                `alter\\s+table\\s+public\\.${t}\\s+enable\\s+row\\s+level\\s+security`,
                "i",
            ).test(clean)
        )
            problems.push(`${t}: RLS not enabled`);
        if (!new RegExp(`create\\s+policy\\s+\\w+\\s+on\\s+public\\.${t}\\b`, "i").test(clean))
            problems.push(`${t}: no policy`);
    }
    return problems;
}

// Runs the behavioural proofs; returns the list of broken guarantees.
async function behaviourProblems(sql: string): Promise<string[]> {
    const db = new PGlite();
    const problems: string[] = [];
    try {
        await db.exec(SUPABASE_STUB);
        await db.exec(sql);
        await db.exec(`insert into auth.users values ('${A}'), ('${B}');`);

        const as = async <T>(user: string | null, query: string): Promise<T[]> => {
            await db.exec(user ? "set role authenticated" : "set role anon");
            await db.exec(`set request.jwt.claim.sub = '${user ?? ""}'`);
            try {
                return (await db.query<T>(query)).rows;
            } finally {
                await db.exec("reset role");
            }
        };
        const fails = async (user: string | null, query: string) => {
            try {
                await as(user, query);
                return false;
            } catch {
                return true;
            }
        };

        // A and B each save progress for the same line.
        for (const u of [A, B]) {
            await as(
                u,
                `insert into public.line_progress (user_id, line_key, learned_at)
                         values ('${u}', 'italian-game/giuoco-pianissimo', now())`,
            );
            await as(
                u,
                `insert into public.learner (user_id, last_opened)
                         values ('${u}', '{"slug":"italian-game","at":"2026-12-10"}')`,
            );
        }

        const mine = await as<{ user_id: string }>(A, "select user_id from public.line_progress");
        if (mine.length !== 1 || mine[0]?.user_id !== A)
            problems.push("a user sees other users' progress");
        const learners = await as<{ user_id: string }>(A, "select user_id from public.learner");
        if (learners.length !== 1) problems.push("a user sees other learners' rows");

        if (
            !(await fails(
                A,
                `insert into public.line_progress (user_id, line_key) values ('${B}', 'x/yz')`,
            ))
        )
            problems.push("a user can write progress as someone else");
        await as(A, `update public.line_progress set learned_at = null where user_id = '${B}'`);
        await as(A, `delete from public.line_progress where user_id = '${B}'`);
        const bRows = await as<{ learned_at: string | null }>(
            B,
            "select learned_at from public.line_progress",
        );
        if (bRows.length !== 1 || bRows[0]?.learned_at === null)
            problems.push("a user can change or delete someone else's progress");
        await as(
            A,
            `update public.learner set repertoire = '{"x":{"on":true,"at":"2026"}}' where user_id = '${B}'`,
        );
        const bRep = await as<{ repertoire: unknown }>(B, "select repertoire from public.learner");
        if (JSON.stringify(bRep[0]?.repertoire ?? {}) !== "{}")
            problems.push("a user can change someone else's repertoire");

        // The linked Chess.com account: B links one; A can neither see nor overwrite it.
        const link = `{"username":"bee","at":"2026-12-23T00:00:00.000Z","through":null,"last":"bee"}`;
        await as(B, `update public.learner set chesscom = '${link}' where user_id = '${B}'`);
        const seen = await as<{ chesscom: unknown }>(
            A,
            "select chesscom from public.learner where chesscom is not null",
        );
        if (seen.length !== 0) problems.push("a user can read someone else's Chess.com link");
        // No WHERE: Postgres then applies only the update policy, not the select one.
        await as(
            A,
            `update public.learner set chesscom = '{"username":"eve","at":"2027","through":null}'`,
        );
        const bLink = await as<{ chesscom: { username?: string } | null }>(
            B,
            "select chesscom from public.learner",
        );
        if (bLink[0]?.chesscom?.username !== "bee")
            problems.push("a user can change someone else's Chess.com link");
        const anonLink = await as<unknown>(
            null,
            "select chesscom from public.learner where chesscom is not null",
        ).catch(() => []);
        if (anonLink.length !== 0) problems.push("anonymous visitors can read Chess.com links");
        if (
            !(await fails(
                null,
                `update public.learner set chesscom = '{"username":"eve","at":"2027","through":null}'`,
            ))
        ) {
            const after = await as<{ chesscom: { username?: string } | null }>(
                B,
                "select chesscom from public.learner",
            );
            if (after[0]?.chesscom?.username !== "bee")
                problems.push("anonymous visitors can change Chess.com links");
        }

        // A stale device's whole-row upsert (as PostgREST sends it) can't regress B's link: null
        // never replaces it, an older `at` loses, and the same account keeps the later `through`.
        type Link = { username: string | null; at: string; through: string | null; last: string };
        const push = (l: Link | null) =>
            as(
                B,
                `insert into public.learner (user_id, chesscom)
                     values ('${B}', ${l ? `'${JSON.stringify(l)}'` : "null"})
                     on conflict (user_id) do update set chesscom = excluded.chesscom`,
            );
        const bNow = async () =>
            (await as<{ chesscom: Link | null }>(B, "select chesscom from public.learner"))[0]
                ?.chesscom ?? null;
        const T1 = "2026-12-23T00:00:00.000Z";
        const stale: [string, Link | null, Link][] = [
            [
                "a later through for the same link applies",
                { username: "bee", at: T1, through: "2026-12-20T00:00:00.000Z", last: "bee" },
                { username: "bee", at: T1, through: "2026-12-20T00:00:00.000Z", last: "bee" },
            ],
            [
                "a stale push of null",
                null,
                { username: "bee", at: T1, through: "2026-12-20T00:00:00.000Z", last: "bee" },
            ],
            [
                "a stale push with an older at",
                {
                    username: "zed",
                    at: "2026-12-01T00:00:00.000Z",
                    through: "2026-12-30T00:00:00.000Z",
                    last: "zed",
                },
                { username: "bee", at: T1, through: "2026-12-20T00:00:00.000Z", last: "bee" },
            ],
            [
                "a stale push with an older through",
                { username: "bee", at: T1, through: "2026-12-10T00:00:00.000Z", last: "bee" },
                { username: "bee", at: T1, through: "2026-12-20T00:00:00.000Z", last: "bee" },
            ],
            [
                "a newer relink of the same account (any case) with an older through",
                {
                    username: "Bee",
                    at: "2026-12-24T00:00:00.000Z",
                    through: "2026-12-15T00:00:00.000Z",
                    last: "Bee",
                },
                {
                    username: "Bee",
                    at: "2026-12-24T00:00:00.000Z",
                    through: "2026-12-20T00:00:00.000Z",
                    last: "Bee",
                },
            ],
            [
                "a newer link of another account starts its own through",
                { username: "zed", at: "2026-12-25T00:00:00.000Z", through: null, last: "zed" },
                { username: "zed", at: "2026-12-25T00:00:00.000Z", through: null, last: "zed" },
            ],
        ];
        for (const [what, sent, want] of stale) {
            await push(sent);
            const got = await bNow();
            const same =
                got !== null &&
                (Object.keys(want) as (keyof Link)[]).every((k) => got[k] === want[k]);
            if (!same) problems.push(`the Chess.com link regresses on ${what}`);
        }
        if (!(await fails(A, `update public.line_progress set user_id = '${B}'`)))
            problems.push("a user can hand their rows to someone else");

        // Puzzles: A and B have both tried "both"; only A has tried "mine".
        const puzzle = (user: string, id: string) =>
            `insert into public.puzzle_progress (user_id, puzzle_id, slug, solved, step, due, at)
                 values ('${user}', '${id}', 'italian-game', false, 1, now(), now())`;
        await as(A, puzzle(A, "both"));
        await as(A, puzzle(A, "mine"));
        await as(B, puzzle(B, "both"));
        const puzzles = await as<{ user_id: string }>(A, "select * from public.puzzle_progress");
        if (puzzles.length !== 2 || puzzles.some((x) => x.user_id !== A))
            problems.push("a user sees other users' puzzles");
        if (!(await fails(A, puzzle(B, "new"))))
            problems.push("a user can add puzzles as someone else");
        const handOver = `update public.puzzle_progress set user_id = '${B}' where puzzle_id = 'mine'`;
        if (!(await fails(A, handOver)))
            problems.push("a user can hand their puzzles to someone else");
        // No WHERE, so only the update and the delete policies stand in the way.
        await as(A, "update public.puzzle_progress set solved = true").catch(() => []);
        const bSolved = await as<{ solved: boolean }>(
            B,
            `select solved from public.puzzle_progress where puzzle_id = 'both'`,
        );
        if (bSolved.length !== 1 || bSolved[0]?.solved !== false)
            problems.push("a user can change someone else's puzzles");
        await as(A, "delete from public.puzzle_progress");
        const bLeft = await as<unknown>(
            B,
            `select 1 from public.puzzle_progress where puzzle_id = 'both'`,
        );
        if (bLeft.length !== 1) problems.push("a user can delete someone else's puzzles");
        const aLeft = await as<unknown>(
            A,
            `select 1 from public.puzzle_progress where user_id = '${A}'`,
        );
        if (aLeft.length !== 0) problems.push("a user can't delete their own puzzles");
        const anonPuzzles = await as<unknown>(null, "select * from public.puzzle_progress").catch(
            () => [],
        );
        if (anonPuzzles.length !== 0) problems.push("anonymous visitors can read puzzles");
        if (!(await fails(null, puzzle(A, "anon"))))
            problems.push("anonymous visitors can write puzzles");

        const anonRead = await as<unknown>(null, "select * from public.line_progress").catch(
            () => [],
        );
        if (anonRead.length !== 0) problems.push("anonymous visitors can read progress");
        if (
            !(await fails(
                null,
                `insert into public.line_progress (user_id, line_key) values ('${A}', 'x/yz')`,
            ))
        )
            problems.push("anonymous visitors can write progress");
    } catch (e) {
        problems.push(`migration failed: ${(e as Error).message}`);
    } finally {
        await db.close();
    }
    return problems;
}

console.log("check-rls");
const sql = migrations.join("\n");
const s = staticProblems(sql);
say(
    s.length === 0,
    `every public table enables RLS and has a policy${s.length ? `: ${s.join("; ")}` : ""}`,
);
const b = await behaviourProblems(sql);
say(b.length === 0, `users reach only their own rows${b.length ? `: ${b.join("; ")}` : ""}`);

// --- Mutation tests: each breakage below must be reported (as `problem`, when one is named). ---
const caught = async (what: string, edit: (sql: string) => string, problem?: string) => {
    const broken = edit(sql);
    if (broken === sql) return say(false, `mutation "${what}" did not apply`);
    const found = [...staticProblems(broken), ...(await behaviourProblems(broken))];
    say(problem ? found.includes(problem) : found.length > 0, `catches ${what}`);
};
await caught("RLS left off", (q) =>
    q.replace(/alter table public\.line_progress enable row level security;/, ""),
);
await caught("a policy that lets everyone read", (q) =>
    q.replace(
        /for select to authenticated using \(user_id = \(select auth\.uid\(\)\)\);/,
        "for select to authenticated using (true);",
    ),
);
await caught("a write policy without an owner check", (q) =>
    q.replace(
        /(line_progress_insert[\s\S]*?)with check \(user_id = \(select auth\.uid\(\)\)\)/,
        "$1with check (true)",
    ),
);
await caught("a learner update without an owner check", (q) =>
    q.replace(
        /(learner_update[\s\S]*?)using \(user_id = \(select auth\.uid\(\)\)\) with check \(user_id = \(select auth\.uid\(\)\)\)/,
        "$1using (true) with check (true)",
    ),
);
await caught("the Chess.com keep trigger missing", (q) =>
    q.replace(/create trigger learner_keep_chesscom[\s\S]*?;/, ""),
);
await caught(
    "anonymous access granted",
    (q) => `${q}\ngrant all on public.line_progress to anon;
create policy anon_read on public.line_progress for select to anon using (true);`,
);

await caught(
    "RLS left off the puzzles",
    (q) => q.replace(/alter table public\.puzzle_progress enable row level security;/, ""),
    "a user sees other users' puzzles",
);
const OWN = String.raw`\(user_id = \(select auth\.uid\(\)\)\)`;
for (const [policy, find, open, problem] of [
    ["select", `using ${OWN}`, "using (true)", "a user sees other users' puzzles"],
    ["insert", `with check ${OWN}`, "with check (true)", "a user can add puzzles as someone else"],
    [
        "update",
        `using ${OWN} with check ${OWN}`,
        "using (true) with check (true)",
        "a user can change someone else's puzzles",
    ],
    ["delete", `using ${OWN}`, "using (true)", "a user can delete someone else's puzzles"],
] as const)
    await caught(
        `a puzzle ${policy} without an owner check`,
        (q) =>
            q.replace(
                new RegExp(`(create policy puzzle_progress_${policy} [^;]*?)${find}`),
                `$1${open}`,
            ),
        problem,
    );
await caught(
    "anonymous access to puzzles granted",
    (q) => `${q}\ngrant all on public.puzzle_progress to anon;
create policy anon_puzzles on public.puzzle_progress for select to anon using (true);`,
    "anonymous visitors can read puzzles",
);

console.log(failed ? "check-rls: FAILED" : "check-rls: ok");
process.exit(failed ? 1 : 0);
