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
        if (!(await fails(A, `update public.line_progress set user_id = '${B}'`)))
            problems.push("a user can hand their rows to someone else");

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

// --- Mutation tests: each breakage below must be reported. -----------------------------------
const caught = async (what: string, edit: (sql: string) => string) => {
    const broken = edit(sql);
    if (broken === sql) return say(false, `mutation "${what}" did not apply`);
    const found = staticProblems(broken).length + (await behaviourProblems(broken)).length;
    say(found > 0, `catches ${what}`);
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
await caught(
    "anonymous access granted",
    (q) => `${q}\ngrant all on public.line_progress to anon;
create policy anon_read on public.line_progress for select to anon using (true);`,
);

console.log(failed ? "check-rls: FAILED" : "check-rls: ok");
process.exit(failed ? 1 : 0);
