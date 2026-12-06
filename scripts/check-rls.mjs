// Static check over supabase/migrations: every table created in `public` must enable RLS and
// have at least one policy. (The DB-level "clients cannot write money" proof is in
// check-ledger-invariants.)
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../supabase/migrations/", import.meta.url);
const sql = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(new URL(f, dir), "utf8"))
    .join("\n")
    .replace(/--.*$/gm, "");

const tables = [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi)].map(
    (m) => m[1],
);

const problems = [];
for (const table of tables) {
    const rls = new RegExp(
        `alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`,
        "i",
    );
    const policy = new RegExp(`create\\s+policy\\s+\\w+\\s+on\\s+public\\.${table}\\b`, "i");
    if (!rls.test(sql)) problems.push(`${table}: RLS not enabled`);
    if (!policy.test(sql)) problems.push(`${table}: no policy`);
}

if (problems.length) {
    console.error("check-rls: failed\n  " + problems.join("\n  "));
    process.exit(1);
}
console.log(`check-rls: ok (${tables.length} tables)`);
