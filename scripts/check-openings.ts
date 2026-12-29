// Gate for the lesson content (docs/decisions/content.md). Fails when any PGN in
// packages/openings/content has an illegal move, a learner move without a comment, a bad tag,
// a bad arrow, a duplicate line, or a line that never passes through its claimed opening in
// the Lichess catalog, or when the iOS app's copy (src/app-json.ts) lacks a learner step's
// legal moves. The puzzles (src/build-puzzles.ts) must all be legal, on the learner's side, named
// by an idea, and exactly 10 of each level for every opening. It then breaks a copy of the
// content on purpose and confirms each kind of breakage is caught, so the check can't quietly go
// blind.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
    appJsonProblems,
    toAppOpenings,
    type AppOpening,
    type AppStep,
} from "../packages/openings/src/app-json";
import { legalUcis, matingUcis } from "../packages/shared/src/chess";
import { buildAll, PUZZLE_FILE, type BuildResult } from "../packages/openings/src/build";
import {
    buildPuzzles,
    puzzleJsonProblems,
    toAppPuzzles,
} from "../packages/openings/src/build-puzzles";
import { PUZZLE_THEMES } from "../packages/openings/src/puzzle-themes";
import {
    PUZZLE_LEVELS,
    PUZZLES_PER_LEVEL,
    SIDELINE_MAX_LEARNER_MOVES,
    type Puzzle,
} from "../packages/openings/src/types";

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
say(
    real.openings.every((o) =>
        o.lines.every((l) =>
            l.kind === "main"
                ? l.branchPly === 0
                : l.branchPly > 0 && l.branchPly <= l.steps.length,
        ),
    ),
    "every line has a kind and a branch ply",
);

// The iOS app's JSON: the same openings, plus each learner step's legal moves.
const app = toAppOpenings(real.openings);
const appProblems = appJsonProblems(app);
say(
    appProblems.length === 0,
    `every learner step in the app JSON has legal moves holding its own${appProblems.length ? ":" : ""}`,
);
for (const p of appProblems.slice(0, 10)) console.log(`         ${p}`);
const withoutLegal = app.map((o) => ({
    ...o,
    lines: o.lines.map((l) => ({
        ...l,
        steps: l.steps.map(({ legal: _legal, ...s }) => s),
    })),
}));
say(
    isDeepStrictEqual(withoutLegal, real.openings),
    "the app JSON is the site's openings plus legal",
);
// Every legal move, not just the played one: hand-counted positions with castling, en passant
// and promotion, so the app never calls a legal move illegal.
{
    const has = (fen: string, moves: string[], count: number) => {
        const legal = legalUcis(fen);
        return legal.length === count && moves.every((m) => legal.includes(m));
    };
    say(
        has("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", ["e2e4", "g1f3"], 20) &&
            has("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", ["e1g1", "e1c1"], 26) &&
            has("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", ["e5d6"], 7) &&
            has("8/4P3/8/8/8/8/k7/4K3 w - - 0 1", ["e7e8q", "e7e8r", "e7e8b", "e7e8n"], 9),
        "legal moves include castling, en passant and every promotion",
    );
}
say(
    app.every((o) =>
        o.lines.every((l) =>
            l.steps.every((s) => !s.legal || s.legal.every((u, i, a) => i === 0 || a[i - 1]! < u)),
        ),
    ),
    "legal moves are sorted and unique",
);
{
    // Break a copy of the app JSON on purpose; each breakage must be reported.
    const firstLearner = (a: AppOpening[]): AppStep =>
        a.flatMap((o) => o.lines.flatMap((l) => l.steps.filter((s) => s.color === o.side)))[0]!;
    const appCaught = (label: string, edit: (s: AppStep) => void, expect: RegExp) => {
        const copy = structuredClone(app);
        edit(firstLearner(copy));
        say(
            appJsonProblems(copy).some((e) => expect.test(e)),
            `catches ${label}`,
        );
    };
    appCaught(
        "a learner step with no legal moves in the app JSON",
        (s) => delete s.legal,
        /learner step has no legal moves/,
    );
    appCaught(
        "legal moves that lack the played move",
        (s) => (s.legal = s.legal!.filter((u) => u !== s.uci)),
        /legal moves lack the played move/,
    );
}

// --- Mutation tests: each breakage below must be reported. -----------------------------------
const CONTENT = join(import.meta.dirname, "../packages/openings/content");
// Pinned, so a new file sorting first can't silently change what the mutations hit.
const sample = "italian-game.pgn";

function mutated(edit: (pgn: string) => string): BuildResult {
    const dir = mkdtempSync(join(tmpdir(), "check-openings-"));
    try {
        cpSync(CONTENT, dir, { recursive: true });
        const path = join(dir, sample!);
        writeFileSync(path, edit(readFileSync(path, "utf8")));
        return buildAll(dir, null); // the lessons only
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

if (sample) {
    const caught = (label: string, edit: (p: string) => string, expect: RegExp) => {
        const { errors } = mutated(edit);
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

    // Sidelines: each is appended to the scratch copy as an extra game. 3...Be7 (the Hungarian
    // Defence) is ply 6 and no Italian main line plays it. White's first three moves carry no
    // comment, so they must inherit one from the main lines.
    const sideline = (tags: string, moves: string) =>
        `${tags}\n[Line "Test sideline"]\n[Plans "Test plans."]\n\n${moves} *\n`;
    const append = (game: string) => (p: string) => `${p.trimEnd()}\n\n${game}`;
    const HUNGARIAN =
        "1. e4 e5 2. Nf3 Nc6 3. Bc4 Be7 4. d4 {Take the centre.} d6 5. Nc3 {Develop.}";
    const valid = mutated(append(sideline('[Kind "sideline"]', HUNGARIAN)));
    const added = valid.openings
        .find((o) => o.slug === sample.replace(/\.pgn$/, ""))
        ?.lines.find((l) => l.name === "Test sideline");
    say(
        valid.errors.length === 0 &&
            added?.kind === "sideline" &&
            added.branchPly === 6 &&
            added.steps[5]?.san === "Be7" &&
            added.steps.every((s) => s.color !== "white" || s.comment),
        `builds a valid sideline (kind ${added?.kind}, branch ply ${added?.branchPly})` +
            (valid.errors.length ? `: ${valid.errors[0]}` : ""),
    );

    // A sideline with its own [Family] (it leaves the Italian before 3.Bc4) builds too.
    const philidor = mutated(
        append(
            sideline(
                '[Kind "sideline"]\n[Family "Philidor Defense"]',
                "1. e4 e5 2. Nf3 d6 3. d4 {Strike the centre.} exd4 4. Nxd4 {Recapture.}",
            ),
        ),
    );
    const phil = philidor.openings
        .find((o) => o.slug === sample.replace(/\.pgn$/, ""))
        ?.lines.find((l) => l.name === "Test sideline");
    say(
        philidor.errors.length === 0 && phil?.branchPly === 4,
        `builds a sideline with its own Family (branch ply ${phil?.branchPly})` +
            (philidor.errors.length ? `: ${philidor.errors[0]}` : ""),
    );

    caught(
        "a sideline that continues a main line past its end",
        // The whole Giuoco Pianissimo, then one more pair of moves.
        (p) => {
            const main = p.split(/\n\n(?=\[)/)[0]!;
            const moves = main.slice(main.indexOf("\n\n") + 2).replace(/\s*\*\s*$/, "");
            return append(sideline('[Kind "sideline"]', `${moves} Rb8 11. Nf1 {x}`))(p);
        },
        /continues main line "Giuoco Pianissimo" past its end/,
    );
    caught(
        "two sidelines with the same moves",
        (p) =>
            append(sideline('[Kind "sideline"]', HUNGARIAN).replace("Test sideline", "Twin"))(
                append(sideline('[Kind "sideline"]', HUNGARIAN))(p),
            ),
        /has the same moves as the sideline/,
    );
    caught(
        "an unknown Kind",
        append(sideline('[Kind "side"]', HUNGARIAN)),
        /\[Kind "side"\] must be one of/,
    );
    caught(
        "a sideline that never leaves the main lines",
        // The first nine plies of the Giuoco Pianissimo.
        append(
            sideline(
                '[Kind "sideline"]',
                "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 {Solid.}",
            ),
        ),
        /duplicates main line "Giuoco Pianissimo"/,
    );
    caught(
        "a sideline with a wrong Family",
        append(sideline('[Kind "sideline"]\n[Family "Grob Opening"]', HUNGARIAN)),
        /Test sideline.*never passes through Grob Opening/,
    );
    // Quiet pawn and king moves after the Hungarian, enough for one more learner move than
    // the maximum.
    const LONG = `${HUNGARIAN} Nf6 6. h3 {x} O-O 7. O-O {x} h6 8. a3 {x} a6 9. b3 {x} b6
        10. Re1 {x} Re8 11. Kh1 {x} Kh8 12. Kh2 {x} Kh7 13. g3 {x}`;
    caught(
        `a sideline over ${SIDELINE_MAX_LEARNER_MOVES} learner moves`,
        append(sideline('[Kind "sideline"]', LONG)),
        /a sideline has at most \d+ learner moves \(this one has 13\)/,
    );
    caught(
        "a Family tag on a later main line",
        (p) =>
            p.replace(
                '[Line "Central break with d4"]',
                '[Line "Central break with d4"]\n[Family "Italian Game"]',
            ),
        /only the first game or a sideline may carry a \[Family\]/,
    );
    caught(
        "a sideline as the first game",
        (p) => `[Kind "sideline"]\n${p}`,
        /the first game must be a main line/,
    );
    caught(
        "a sideline that branches on the learner's move",
        append(
            sideline(
                '[Kind "sideline"]\n[Family "Scotch Game"]',
                "1. e4 e5 2. Nf3 Nc6 3. d4 {Strike.} exd4 4. Nxd4 {Recapture.}",
            ),
        ),
        /leaves the main lines with the learner's own move/,
    );
}

// --- Puzzles -------------------------------------------------------------------------------------
{
    const list = Object.values(real.puzzles).flat();
    say(
        list.length === real.openings.length * PUZZLE_LEVELS.length * PUZZLES_PER_LEVEL,
        `${list.length} puzzles found, ${PUZZLES_PER_LEVEL} of each level for every opening`,
    );
    const problems = [
        ...puzzleJsonProblems(real.puzzles, false),
        ...puzzleJsonProblems(toAppPuzzles(real.puzzles), true).map((p) => `app: ${p}`),
    ];
    say(problems.length === 0, "every puzzle has an idea and every checkmate");
    for (const p of problems.slice(0, 10)) console.log(`         ${p}`);
    say(
        real.openings.every((o) =>
            real.puzzles[o.slug]?.every(
                (p, i, all) =>
                    p.steps.length % 2 === 0 &&
                    p.steps.every((s, j) => (s.color === o.side) === (j % 2 === 1)) &&
                    (i === 0 || all[i - 1]!.rating <= p.rating),
            ),
        ),
        "puzzles are easiest first, and the learner moves second and last",
    );
    // Counted by hand: queen and rook can each mate on the back rank, and a rook on the seventh
    // leaves a pawn four ways to promote, two of them checkmate.
    say(
        matingUcis("6k1/5ppp/8/8/8/8/3Q4/4R1K1 w - - 0 1").join(" ") === "d2d8 e1e8" &&
            matingUcis("7k/R7/8/8/8/8/8/K7 w - - 0 1").length === 0 &&
            matingUcis("7k/R3P3/8/8/8/8/8/K7 w - - 0 1").join(" ") === "e7e8q e7e8r",
        "finds every checkmating move",
    );
    say(
        new Set(PUZZLE_THEMES.map((t) => t.theme)).size === PUZZLE_THEMES.length,
        "every puzzle theme has one sentence",
    );

    // Break a copy of puzzles.tsv on purpose; each breakage must be reported.
    const tsv = readFileSync(PUZZLE_FILE, "utf8");
    // One opening's puzzles are enough, and quicker.
    const rows = tsv
        .trimEnd()
        .split("\n")
        .slice(0, 1 + PUZZLE_LEVELS.length * PUZZLES_PER_LEVEL);
    const COLUMN = { id: 0, slug: 1, fen: 4, moves: 5, themes: 6 };
    const caught = (label: string, edit: (rows: string[][]) => string[][], expect: RegExp) => {
        const errors: string[] = [];
        const cells = edit(rows.slice(1).map((r) => r.split("\t")));
        buildPuzzles(
            [rows[0]!, ...cells.map((c) => c.join("\t"))].join("\n"),
            real.openings,
            errors,
        );
        say(
            errors.some((e) => expect.test(e)),
            `catches ${label}`,
        );
    };
    const set = (column: keyof typeof COLUMN, value: (old: string) => string) => (r: string[][]) =>
        r.map((c, i) => (i === 0 ? c.map((x, j) => (j === COLUMN[column] ? value(x) : x)) : c));
    const id = rows[1]!.split("\t")[0]!;
    const about = (what: string) => new RegExp(`^puzzle ${id} .*${what}`);
    caught(
        "an illegal solution move",
        // A piece can't move to the square it stands on.
        set("moves", (m) => m.replace(/ (..)../, " $1$1")),
        about("illegal move"),
    );
    caught(
        "a malformed move",
        set("moves", (m) => m.replace(/ ..../, " Nf3")),
        about("malformed"),
    );
    caught(
        "a solution that ends on the opponent's move",
        set("moves", (m) => m.split(" ").slice(0, -1).join(" ")),
        about("even number of moves"),
    );
    caught(
        "a puzzle for the wrong side",
        // Move it to an opening learned from the other side.
        (r) => {
            const side = real.openings.find((o) => o.slug === r[0]![COLUMN.slug])!.side;
            const other = real.openings.find((o) => o.side !== side)!.slug;
            return set("slug", () => other)(r);
        },
        about("wrong side"),
    );
    caught(
        "a puzzle whose themes name no idea",
        set("themes", () => "short middlegame advantage"),
        about("no idea"),
    );
    caught(
        "a checkmate before the last move",
        // Two rooks against a bare king: 1...Kg8 allows Rb8 mate, but the solution waits a move.
        (r) => {
            const white = real.openings.find((o) => o.side === "white")!.slug;
            const waits = set("moves", () => "h8g8 g1g2 g8h8 b1b8")(set("slug", () => white)(r));
            return set("fen", () => "7k/R7/8/8/8/8/8/1R4K1 b - - 0 1")(waits);
        },
        about("a checkmate before the last move"),
    );
    caught(
        "an unknown opening",
        set("slug", () => "grob-opening"),
        about("unknown opening"),
    );
    caught("a duplicate id", (r) => [r[0]!, ...r], about("duplicate id"));
    caught(
        "a repeated position",
        (r) => [["zzzzz", ...r[0]!.slice(1)], ...r],
        about("duplicate position"),
    );
    caught("29 puzzles for an opening", (r) => r.slice(1), /^puzzles for .*: 9 easy ones/);
    {
        const { errors } = buildAll(undefined, join(tmpdir(), "no-such-puzzles.tsv"));
        say(
            errors.some((e) => e.startsWith("puzzles")),
            "catches a missing puzzles.tsv through the content build",
        );
    }

    // And break the built JSON.
    const mateIn = (ps: Puzzle[], mates: number) =>
        ps.find((p) => (p.steps[p.steps.length - 1]!.mates?.length ?? 0) >= mates)!;
    const jsonCaught = (
        label: string,
        app: boolean,
        edit: (ps: Puzzle[]) => void,
        expect: RegExp,
    ) => {
        const some = [mateIn(list, 2), ...list.slice(0, 20)];
        const copy = structuredClone(app ? toAppPuzzles({ some }) : { some });
        edit(copy.some!);
        const found = puzzleJsonProblems(copy, app);
        say(
            found.some((e) => expect.test(e)),
            `catches ${label}`,
        );
    };
    const last = (ps: Puzzle[]) => ps[0]!.steps[ps[0]!.steps.length - 1]!;
    jsonCaught("a missing idea", false, (ps) => (ps[0]!.idea = ""), /no idea/);
    jsonCaught(
        "a checkmate without mates",
        false,
        (ps) => delete last(ps).mates,
        /mates lacks its own move/,
    );
    jsonCaught(
        "an incomplete mates",
        false,
        (ps) => (last(ps).mates = [last(ps).uci]),
        /mates isn't every checkmate/,
    );
    jsonCaught(
        "legal that lacks the step's own move",
        true,
        (ps) => (last(ps).legal = last(ps).legal!.filter((u) => u !== last(ps).uci)),
        /legal lacks its own move/,
    );
    jsonCaught(
        "legal that lacks another move",
        true,
        (ps) => (last(ps).legal = [last(ps).uci]),
        /legal isn't every legal move/,
    );
    jsonCaught(
        "a second checkmate without its otherMates",
        true,
        (ps) => delete last(ps).otherMates,
        /otherMates isn't every other checkmate/,
    );
    jsonCaught(
        "a wrong position after another checkmate",
        true,
        (ps) => (Object.values(last(ps).otherMates!)[0]!.fenAfter = last(ps).fenAfter),
        /otherMates isn't every other checkmate/,
    );
    jsonCaught(
        "otherMates in the site's JSON",
        false,
        (ps) => (last(ps).otherMates = {}),
        /otherMates isn't every other checkmate/,
    );
    jsonCaught(
        "legal in the site's JSON",
        false,
        (ps) => (last(ps).legal = [last(ps).uci]),
        /shouldn't carry legal/,
    );

    // The iPhone's copy is the site's plus legal and otherMates, and nothing else.
    const withoutAppFields = (all: Record<string, Puzzle[]>) =>
        Object.fromEntries(
            Object.entries(all).map(([slug, ps]) => [
                slug,
                ps.map((p) => ({
                    ...p,
                    steps: p.steps.map(({ legal: _legal, otherMates: _others, ...s }) => s),
                })),
            ]),
        );
    const appPuzzles = toAppPuzzles(real.puzzles);
    const inStep = () => isDeepStrictEqual(withoutAppFields(appPuzzles), real.puzzles);
    say(inStep(), "the app's puzzles are the site's plus legal and otherMates");
    const drifted = Object.values(appPuzzles).flat()[0]!;
    drifted.rating++;
    say(!inStep(), "catches app puzzles that drift from the site's");
}

if (failed) {
    console.error("check-openings: FAILED");
    process.exit(1);
}
console.log("check-openings: ok");
