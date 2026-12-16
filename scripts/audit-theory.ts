// Theory audit (manual, needs network; not part of `pnpm check`). Walks every lesson line and
// asks the Lichess Masters database (over-the-board games, 2200+) how often each move was played
// from that exact position. Flags learner moves that masters rarely play or that score clearly
// worse than the main move, and opponent replies that learners would rarely meet. Writes the
// evidence to docs/content-audit.md. See docs/decisions/content.md.
//
//   pnpm audit:theory            (uses .cache/explorer.json, fetching only what's missing)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAll } from "../packages/openings/src/build";

const ROOT = join(import.meta.dirname, "..");
const CACHE = join(ROOT, ".cache/explorer.json");
const REPORT = join(ROOT, "docs/content-audit.md");

// Thresholds (documented in docs/decisions/content.md).
const MIN_GAMES = 20; // a learner move needs at least this many master games
const TOP_N = 3; // ...and must be among the N most played
const SCORE_GAP = 0.08; // ...and must not score this much worse than the main move
const MIN_REPLY_SHARE = 0.1; // an opponent reply should be at least this common
// A sideline's deviating opponent move (at its branchPly) needs only this share or this many
// master games: rarer deviations aren't worth a lesson.
const MIN_BRANCH_SHARE = 0.03;
const MIN_BRANCH_GAMES = 300;
const THIN = 50; // positions with fewer master games are "thin": decided by a second source

type ExplorerMove = { uci: string; san: string; white: number; draws: number; black: number };
type Explorer = { white: number; draws: number; black: number; moves: ExplorerMove[] };

const cache: Record<string, Explorer> = existsSync(CACHE)
    ? JSON.parse(readFileSync(CACHE, "utf8"))
    : {};
const saveCache = () => {
    mkdirSync(join(ROOT, ".cache"), { recursive: true });
    writeFileSync(CACHE, JSON.stringify(cache));
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function explore(fen: string): Promise<Explorer> {
    const hit = cache[fen];
    if (hit) return hit;
    const url = `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&moves=12&topGames=0`;
    for (let attempt = 0; ; attempt++) {
        const res = await fetch(url, { headers: { "User-Agent": "chesshouse-theory-audit" } });
        if (res.status === 429) {
            console.log("  rate limited, waiting 60s");
            await sleep(60_000);
            continue;
        }
        if (!res.ok) {
            if (attempt < 3) {
                await sleep(3000);
                continue;
            }
            throw new Error(`explorer ${res.status} for ${fen}`);
        }
        const data = (await res.json()) as Explorer;
        cache[fen] = { white: data.white, draws: data.draws, black: data.black, moves: data.moves };
        if (Object.keys(cache).length % 25 === 0) saveCache();
        await sleep(1100);
        return cache[fen]!;
    }
}

const total = (m: { white: number; draws: number; black: number }) => m.white + m.draws + m.black;
// Score for the side that played the move (1 = always wins).
const score = (m: ExplorerMove, mover: "white" | "black") =>
    total(m) ? ((mover === "white" ? m.white : m.black) + m.draws / 2) / total(m) : 0;
const pct = (x: number) => `${Math.round(x * 100)}%`;

type Finding = {
    opening: string;
    line: string;
    move: string;
    learner: boolean;
    reason: string;
    games: number;
    positionGames: number;
    top: string;
    fen: string;
};

const { openings, errors } = buildAll();
if (errors.length) {
    console.error("content does not build; run pnpm check first");
    process.exit(1);
}

const findings: Finding[] = [];
let checked = 0;
let verified = 0;
console.log("audit-theory: Lichess Masters database");
for (const o of openings) {
    for (const line of o.lines) {
        process.stdout.write(`  ${o.name}: ${line.name}\n`);
        for (const step of line.steps) {
            const ex = await explore(step.fenBefore);
            checked++;
            const positionGames = total(ex);
            const moves = [...ex.moves].sort((a, b) => total(b) - total(a));
            // Match by SAN: the explorer writes castling as king-takes-rook (e1h1), chess.js as e1g1.
            const plain = (san: string) => san.replace(/[+#]/g, "");
            const mine = moves.find((m) => plain(m.san) === plain(step.san));
            const games = mine ? total(mine) : 0;
            const rank = mine ? moves.indexOf(mine) : -1;
            const learner = step.color === o.side;
            const top = moves
                .slice(0, 3)
                .map((m) => `${m.san} ${total(m)}`)
                .join(", ");
            const moveNo = `${Math.ceil(step.ply / 2)}.${step.color === "black" ? ".." : ""}${step.san}`;
            const add = (reason: string) =>
                findings.push({
                    opening: o.name,
                    line: line.name,
                    move: moveNo,
                    learner,
                    reason,
                    games,
                    positionGames,
                    top,
                    fen: step.fenBefore,
                });

            // Moves up to the one that enters the named opening are the repertoire choice itself
            // (1.c4 for the English, 1...c6 for the Caro-Kann), not something to second-guess.
            // A sideline's own [Family] can be reached after its branch, so its exemption stops
            // before the branch: the moves after it are the sideline's own choices.
            const exemptTo =
                line.kind === "sideline"
                    ? Math.min(line.familyPly, line.branchPly - 1)
                    : line.familyPly;
            if (learner && step.ply <= exemptTo) {
                verified++;
            } else if (learner) {
                const best = moves[0];
                if (games < MIN_GAMES) add(positionGames < THIN ? "thin data" : "rarely played");
                else if (rank >= TOP_N) add(`only #${rank + 1} by games`);
                else if (
                    best &&
                    mine !== best &&
                    total(mine!) >= THIN &&
                    score(best, step.color) - score(mine!, step.color) > SCORE_GAP
                )
                    add(
                        `scores ${pct(score(mine!, step.color))} vs ${pct(score(best, step.color))} for ${best.san}`,
                    );
                else verified++;
            } else {
                const share = positionGames ? games / positionGames : 0;
                const branch = line.kind === "sideline" && step.ply === line.branchPly;
                if (positionGames < THIN) add("thin data");
                else if (branch) {
                    if (share >= MIN_BRANCH_SHARE || games >= MIN_BRANCH_GAMES) verified++;
                    else
                        add(
                            `sideline branch played in ${(share * 100).toFixed(1)}% (needs ${pct(MIN_BRANCH_SHARE)} or ${MIN_BRANCH_GAMES} games)`,
                        );
                } else if (share < MIN_REPLY_SHARE) add(`reply played in ${pct(share)} of games`);
                else verified++;
            }
        }
    }
}
saveCache();

// Keep the hand-written "## Resolutions" section across runs.
const previous = existsSync(REPORT) ? readFileSync(REPORT, "utf8") : "";
const resolutionsAt = previous.indexOf("## Resolutions");
const resolutions =
    resolutionsAt >= 0
        ? previous.slice(resolutionsAt)
        : "## Resolutions\n\nFlagged moves that stay, with the second source that settles them.\n";

const lichess = (fen: string) => `https://lichess.org/analysis/${fen.replace(/ /g, "_")}`;
const rows = findings.map(
    (f) =>
        `| ${f.opening} | ${f.line} | ${f.move} | ${f.learner ? "learner" : "opponent"} | ${f.reason} | ${f.games} of ${f.positionGames} | ${f.top} | [board](${lichess(f.fen)}) |`,
);
writeFileSync(
    REPORT,
    `# Content audit: lesson moves vs. the Lichess Masters database

Generated by \`pnpm audit:theory\` (scripts/audit-theory.ts). Do not edit the table by hand; edit the
lessons and run it again. Decisions for flagged moves that stay are recorded under "Resolutions".

- Moves checked: ${checked}
- Verified by master games: ${verified}
- Flagged: ${findings.length}

Rules: a learner move needs ${MIN_GAMES}+ master games, a top-${TOP_N} rank and a score within ${pct(SCORE_GAP)} of
the main move. An opponent reply should be played in ${pct(MIN_REPLY_SHARE)}+ of master games, except a sideline's
deviating move, which needs ${pct(MIN_BRANCH_SHARE)}+ or ${MIN_BRANCH_GAMES}+ master games. Positions with
under ${THIN} master games are "thin" and are decided by a second source.

| Opening | Line | Move | Side | Why flagged | Master games | Top master moves | Position |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

${resolutions}`,
);
console.log(
    `audit-theory: ${checked} moves, ${verified} verified, ${findings.length} flagged -> docs/content-audit.md`,
);
