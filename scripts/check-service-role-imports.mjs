// The service-role client bypasses RLS. It must never reach a browser bundle:
// no "use client" file may import lib/supabase/admin.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../apps/web/", import.meta.url).pathname;
const skip = new Set(["node_modules", ".next"]);

function* files(dir) {
    for (const name of readdirSync(dir)) {
        if (skip.has(name)) continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) yield* files(path);
        else if (/\.(ts|tsx)$/.test(name)) yield path;
    }
}

const offenders = [];
for (const file of files(root)) {
    const src = readFileSync(file, "utf8");
    const isClient = /^\s*["']use client["']/m.test(src.slice(0, 200));
    if (isClient && /from\s+["'][^"']*supabase\/admin["']/.test(src)) {
        offenders.push(file.replace(root, "apps/web/"));
    }
}

if (offenders.length) {
    console.error(
        "check-service-role-imports: client files import the admin client:\n  " +
            offenders.join("\n  "),
    );
    process.exit(1);
}
console.log("check-service-role-imports: ok");
