// Gate for the lesson content (docs/decisions/content.md). Fails when any PGN in
// packages/openings/content has an illegal move, a learner move without a comment, a bad tag,
// a bad arrow, a duplicate line, or a line that never passes through its claimed opening in
// the Lichess catalog. It then breaks a copy of the content on purpose and confirms each kind
// of breakage is caught, so the check can't quietly go blind.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAll } from "../packages/openings/src/build";

let failed = false;
const say = (ok: boolean, msg: string) => {
    if (!ok) failed = true;
    console.log(`${ok ? "  ok  " : "  FAIL"} ${msg}`);
};

console.log("check-openings");
const real = buildAll();
say(real.errors.length === 0, `content builds cleanly${real.errors.length ? ":" : ""}`);
for (const e of real.errors) console.log(`         ${e}`);
say(real.openings.length > 0, `${real.openings.length} openings found`);
say(real.catalog.length > 3000, `Lichess catalog loaded (${real.catalog.length} positions)`);

const slugs = new Set<string>();
for (const o of real.openings) {
    say(!slugs.has(o.slug), `${o.slug}: unique slug`);
    slugs.add(o.slug);
}
say(
    real.openings.every((o) =>
        o.lines.every((l) => l.steps.every((s) => s.color !== o.side || s.comment)),
    ),
    "every learner move has an explanation",
);

// --- Mutation tests: each breakage below must be reported. -----------------------------------
const CONTENT = join(import.meta.dirname, "../packages/openings/content");
// Pinned, so a new file sorting first can't silently change what the mutations hit.
const sample = "italian-game.pgn";

function mutated(edit: (pgn: string) => string): string[] {
    const dir = mkdtempSync(join(tmpdir(), "check-openings-"));
    try {
        cpSync(CONTENT, dir, { recursive: true });
        const path = join(dir, sample!);
        writeFileSync(path, edit(readFileSync(path, "utf8")));
        return buildAll(dir).errors;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

if (sample) {
    const caught = (label: string, edit: (p: string) => string, expect: RegExp) => {
        const errors = mutated(edit);
        say(
            errors.some((e) => expect.test(e)),
            `catches ${label}`,
        );
    };
    caught(
        "an illegal move",
        // The king can't move on move 1, whatever the opening.
        (p) => p.replace(/\b1\. [^\s{]+/, "1. Ke2"),
        /illegal move/,
    );
    caught(
        "a learner move with no comment",
        // Strip every comment: the first learner move then has none and nothing to inherit.
        (p) => p.replace(/\{[^}]*\}/g, ""),
        /needs a comment/,
    );
    caught("a bad arrow", (p) => p.replace(/\[%cal G/, "[%cal Gz9"), /bad arrow|malformed/);
    caught("a missing tag", (p) => p.replace(/\[Summary "[^"]*"\]\n/, ""), /\[Summary/);
    caught(
        "a line outside its opening",
        (p) => p.replace(/\[Family "[^"]*"\]/, '[Family "Grob Opening"]'),
        /never passes through/,
    );
}

if (failed) {
    console.error("check-openings: FAILED");
    process.exit(1);
}
console.log("check-openings: ok");
