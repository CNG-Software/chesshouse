// CLAUDE.md is injected into every agent session, so its size is a budget, measured in BYTES.
import { statSync } from "node:fs";

const LIMIT = 35 * 1024;
const bytes = statSync(new URL("../CLAUDE.md", import.meta.url)).size;

if (bytes > LIMIT) {
    console.error(
        `check-claude-md-size: CLAUDE.md is ${bytes} bytes (limit ${LIMIT}). ` +
            "Move area detail to docs/decisions/.",
    );
    process.exit(1);
}
console.log(`check-claude-md-size: ok (${bytes} / ${LIMIT} bytes)`);
