// Content build: content/*.pgn + data/lichess/*.tsv + data/puzzles/puzzles.tsv ->
// generated/{openings,catalog,puzzles}.json, plus generated/app/{openings,puzzles}.json for the
// iOS app (src/app-json.ts). The puzzles are built by src/build-puzzles.ts.
// `pnpm --filter @chesshouse/openings build` runs it; dev, build and typecheck run it first,
// and scripts/check-openings.ts calls buildAll() to fail on any error.
// Authoring rules (tags, comments, arrows): docs/decisions/content.md.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseGames } from "@mliebelt/pgn-parser";
import { toAppOpenings } from "./app-json";
import { buildPuzzles, toAppPuzzles } from "./build-puzzles";
import { epdOf, isSquare, newGame, trySan } from "@chesshouse/shared/chess";
import {
    LEVELS,
    LINE_KINDS,
    SIDELINE_MAX_LEARNER_MOVES,
    type Arrow,
    type ArrowColor,
    type CatalogEntry,
    type Highlight,
    type Level,
    type Line,
    type LineKind,
    type Opening,
    type Puzzle,
    type Side,
    type Step,
} from "./types";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export type BuildResult = {
    openings: Opening[];
    catalog: CatalogEntry[];
    puzzles: Record<string, Puzzle[]>; // by opening slug, easiest first
    errors: string[];
};

export const PUZZLE_FILE = join(ROOT, "data", "puzzles", "puzzles.tsv");

export function buildAll(
    contentDir = join(ROOT, "content"),
    puzzleFile: string | null = PUZZLE_FILE, // null: the lessons only
): BuildResult {
    const errors: string[] = [];
    const catalog = buildCatalog(errors);
    const byEpd = new Map<string, CatalogEntry>();
    // Later (deeper, more specific) entries win when two share a position.
    for (const entry of catalog) byEpd.set(entry.epd, entry);

    const openings: Opening[] = [];
    const files = readdirSync(contentDir)
        .filter((f) => f.endsWith(".pgn"))
        .sort();
    for (const file of files) {
        const opening = buildOpening(join(contentDir, file), byEpd, errors);
        if (opening) openings.push(opening);
    }
    openings.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    const tsv = puzzleFile && existsSync(puzzleFile) ? readFileSync(puzzleFile, "utf8") : "";
    const puzzles = puzzleFile ? buildPuzzles(tsv, openings, errors) : {};
    return { openings, catalog, puzzles, errors };
}

// --- Lichess catalog ---------------------------------------------------------------------------

function buildCatalog(errors: string[]): CatalogEntry[] {
    const dir = join(ROOT, "data", "lichess");
    const entries: CatalogEntry[] = [];
    for (const file of ["a.tsv", "b.tsv", "c.tsv", "d.tsv", "e.tsv"]) {
        const rows = readFileSync(join(dir, file), "utf8").trim().split("\n").slice(1);
        for (const row of rows) {
            const [, name, moves] = row.split("\t"); // the first column (ECO code) is not used
            if (!name || !moves) {
                errors.push(`catalog ${file}: malformed row "${row}"`);
                continue;
            }
            const game = newGame();
            const sans = moves
                .replace(/\d+\.\s*/g, "")
                .split(/\s+/)
                .filter(Boolean);
            let fen = game.fen();
            let ok = true;
            for (const san of sans) {
                const applied = trySan(game, san);
                if (!applied) {
                    errors.push(`catalog ${file}: illegal ${san} in ${name}`);
                    ok = false;
                    break;
                }
                fen = applied.fenAfter;
            }
            if (ok) entries.push({ name, moves, epd: epdOf(fen), plies: sans.length });
        }
    }
    // Shallow first, so a deeper entry for the same position replaces it in the map above.
    return entries.sort((a, b) => a.plies - b.plies);
}

// --- One opening file ---------------------------------------------------------------------------

type PgnMove = {
    notation: { notation: string };
    commentAfter?: string;
    // The parser puts [%cal]/[%csl] it understands in colorArrows/colorFields, and anything
    // malformed or unknown under its raw key ("cal", "clk", ...).
    commentDiag?: Record<string, unknown> | null;
    variations: unknown[];
    turn: "w" | "b";
};
type PgnGame = {
    tags?: Record<string, unknown>;
    gameComment?: { comment?: string } | null;
    moves: PgnMove[];
};

function buildOpening(
    path: string,
    byEpd: Map<string, CatalogEntry>,
    errors: string[],
): Opening | null {
    const slug = basename(path, ".pgn");
    const where = `content/${slug}.pgn`;
    const fail = (msg: string) => errors.push(`${where}: ${msg}`);

    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail("file name must be kebab-case");

    let games: PgnGame[];
    try {
        games = parseGames(readFileSync(path, "utf8")) as unknown as PgnGame[];
    } catch (e) {
        fail(`does not parse: ${(e as Error).message.split("\n")[0]}`);
        return null;
    }
    if (games.length === 0) {
        fail("has no games");
        return null;
    }

    const head = games[0]!.tags ?? {};
    const tag = (name: string): string | null => {
        const v = head[name];
        return typeof v === "string" && v.trim() ? v.trim() : null;
    };
    const required = (name: string): string => {
        const v = tag(name);
        if (!v) fail(`first game needs a [${name} "..."] tag`);
        return v ?? "";
    };

    const name = required("Opening");
    const side = required("Side") as Side;
    if (side !== "white" && side !== "black") fail(`[Side] must be "white" or "black"`);
    const level = required("Level") as Level;
    if (!LEVELS.includes(level)) fail(`[Level] must be one of ${LEVELS.join(", ")}`);
    const summary = required("Summary");
    const ideas = splitList(required("Ideas"));
    const families = splitList(required("Family"));
    const order = Number(tag("Order") ?? "999");
    if (!Number.isInteger(order)) fail("[Order] must be an integer");

    // A learner move with no comment inherits one from an earlier line that played the same
    // move from the same position, so shared openings moves are written once.
    const explained = new Map<string, Pick<Step, "comment" | "arrows" | "highlights">>();
    const lines: Line[] = [];
    const labels = new Map<Line, string>(); // "line 4 \"Name\"", for errors found after the loop
    const ids = new Set<string>();

    games.forEach((g, i) => {
        const lineTags = g.tags ?? {};
        const lineName = typeof lineTags.Line === "string" ? lineTags.Line.trim() : "";
        const at = `line ${i + 1}${lineName ? ` "${lineName}"` : ""}`;
        if (!lineName) fail(`${at}: needs a [Line "..."] tag`);
        const id = slugify(lineName);
        if (ids.has(id)) fail(`${at}: duplicate line id "${id}"`);
        ids.add(id);
        const plans = typeof lineTags.Plans === "string" ? lineTags.Plans.trim() : "";
        if (!plans) fail(`${at}: needs a [Plans "..."] tag`);

        // [Kind]: absent means a main line; "sideline" is a short lesson for an early deviation.
        const kindTag = typeof lineTags.Kind === "string" ? lineTags.Kind.trim() : "";
        const kind: LineKind = kindTag === "sideline" ? "sideline" : "main";
        if (kindTag && !LINE_KINDS.includes(kindTag as LineKind)) {
            fail(`${at}: [Kind "${kindTag}"] must be one of ${LINE_KINDS.join(", ")}`);
        }
        if (i === 0 && kind === "sideline") {
            fail(`${at}: the first game must be a main line (it defines the opening)`);
        }
        // A per-game [Family] is allowed only on a sideline that leaves the opening before its
        // defining position (1.e4 e5 2.Nf3 d6 is the Philidor, not the Italian). The first
        // game's [Family] is the opening's.
        const ownFamily = typeof lineTags.Family === "string" ? lineTags.Family.trim() : "";
        if (i > 0 && ownFamily && kind !== "sideline") {
            fail(`${at}: only the first game or a sideline may carry a [Family] tag`);
        }
        const lineFamilies =
            i > 0 && kind === "sideline" && ownFamily ? splitList(ownFamily) : families;

        const game = newGame();
        const steps: Step[] = [];
        let deepest: CatalogEntry | null = null;
        let inFamily = false;
        let familyPly = 0;

        for (const [j, m] of g.moves.entries()) {
            const ply = j + 1;
            const san = m.notation.notation;
            if (m.variations.length > 0) {
                fail(`${at}, ply ${ply} (${san}): variations aren't used; make a separate line`);
            }
            const fenBefore = game.fen();
            const applied = trySan(game, san);
            if (!applied) {
                fail(`${at}, ply ${ply}: illegal move ${san}`);
                return;
            }
            const color: Side = ply % 2 === 1 ? "white" : "black";
            const diag = m.commentDiag ?? {};
            const problem = (s: string) => fail(`${at}, ply ${ply} (${san}): ${s}`);
            for (const key of Object.keys(diag)) {
                if (!["comment", "colorArrows", "colorFields"].includes(key)) {
                    problem(`unrecognised or malformed [%${key} ...] annotation`);
                }
            }
            const comment = clean(
                (typeof diag.comment === "string" ? diag.comment : null) ?? m.commentAfter ?? null,
            );
            const arrows = parseArrows(strings(diag.colorArrows), problem);
            const highlights = parseHighlights(strings(diag.colorFields), problem);
            let step: Step = {
                ply,
                san: applied.san,
                uci: applied.uci,
                color,
                fenBefore,
                fenAfter: applied.fenAfter,
                comment,
                arrows,
                highlights,
            };
            const key = `${epdOf(fenBefore)}|${applied.san}`;
            if (comment) {
                if (!explained.has(key)) explained.set(key, { comment, arrows, highlights });
            } else {
                const earlier = explained.get(key);
                if (earlier) step = { ...step, ...earlier };
            }
            if (color === side && !step.comment) {
                fail(`${at}, ply ${ply} (${applied.san}): the learner's move needs a comment`);
            }
            steps.push(step);

            const hit = byEpd.get(epdOf(applied.fenAfter));
            if (hit) {
                deepest = hit;
                if (!inFamily && lineFamilies.some((f) => hit.name.startsWith(f))) {
                    inFamily = true;
                    familyPly = ply;
                }
            }
        }

        if (steps.length < 4) fail(`${at}: a line needs at least 4 moves`);
        const learnerMoves = steps.filter((s) => s.color === side).length;
        if (kind === "sideline" && learnerMoves > SIDELINE_MAX_LEARNER_MOVES) {
            fail(
                `${at}: a sideline has at most ${SIDELINE_MAX_LEARNER_MOVES} learner moves ` +
                    `(this one has ${learnerMoves}); end it where the learner has a clear plan`,
            );
        }
        if (steps.length > 0 && steps[steps.length - 1]!.color !== side) {
            fail(`${at}: should end on the learner's move, so the drill ends on their move`);
        }
        if (!deepest) fail(`${at}: never reaches a named position in the Lichess catalog`);
        else if (!inFamily) {
            fail(
                `${at}: never passes through ${lineFamilies.join(" / ")} in the Lichess catalog ` +
                    `(deepest match: ${deepest.name}). Wrong move order, or [Family] is off.`,
            );
        }

        const line: Line = {
            id,
            name: lineName,
            intro: clean(g.gameComment?.comment ?? null),
            plans,
            catalogName: deepest?.name ?? "",
            familyPly,
            kind,
            branchPly: 0, // set below, once every main line is known
            steps,
        };
        lines.push(line);
        labels.set(line, at);
    });

    // A sideline branches at the first ply where it differs from every main line. One that
    // matches a main line for its whole length teaches nothing new. Transpositions are out of
    // scope: lines are compared move by move.
    const mains = lines.filter((l) => l.kind === "main");
    for (const line of lines) {
        if (line.kind !== "sideline") continue;
        const at = labels.get(line)!;
        let shared = 0;
        let duplicate: Line | null = null;
        let extends_: Line | null = null; // runs on past the end of a main line
        for (const main of mains) {
            let n = 0;
            while (
                n < line.steps.length &&
                n < main.steps.length &&
                line.steps[n]!.uci === main.steps[n]!.uci
            )
                n++;
            if (n === line.steps.length) duplicate ??= main;
            else if (n === main.steps.length) extends_ ??= main;
            shared = Math.max(shared, n);
        }
        if (duplicate) {
            fail(
                `${at}: duplicates main line "${duplicate.name}"; a sideline must leave the main lines`,
            );
            continue;
        }
        // Playing on after a main line's last move isn't an early deviation; it belongs in the
        // main line.
        if (extends_) {
            fail(
                `${at}: continues main line "${extends_.name}" past its end; a sideline starts ` +
                    `with an opponent deviation inside the main lines`,
            );
            continue;
        }
        const twin = lines.find(
            (o) =>
                o !== line &&
                o.kind === "sideline" &&
                lines.indexOf(o) < lines.indexOf(line) &&
                o.steps.length === line.steps.length &&
                o.steps.every((s, i) => s.uci === line.steps[i]!.uci),
        );
        if (twin) {
            fail(`${at}: has the same moves as the sideline "${twin.name}"`);
            continue;
        }
        line.branchPly = shared + 1;
        const branch = line.steps[shared]!;
        if (branch.color === side) {
            fail(
                `${at}: leaves the main lines with the learner's own move ` +
                    `(ply ${branch.ply}, ${branch.san}); a sideline starts with an opponent deviation`,
            );
        }
    }

    if (lines.length === 0) return null;
    const first = lines[0]!;
    const againstSan = first.steps[0]?.san;
    return {
        slug,
        name,
        side,
        level,
        summary,
        ideas,
        against:
            side === "white"
                ? null
                : againstSan === "e4"
                  ? "e4"
                  : againstSan === "d4"
                    ? "d4"
                    : "other",
        order,
        lines,
    };
}

// --- Helpers -----------------------------------------------------------------------------------

const COLORS = new Set(["G", "R", "Y", "B"]);

function parseArrows(raw: string[], fail: (s: string) => void): Arrow[] {
    const out: Arrow[] = [];
    for (const a of raw) {
        const color = a[0] as ArrowColor;
        const from = a.slice(1, 3);
        const to = a.slice(3, 5);
        if (!COLORS.has(color) || !isSquare(from) || !isSquare(to) || a.length !== 5) {
            fail(`bad arrow "${a}" (expected like Ge2e4)`);
        } else out.push({ from, to, color });
    }
    return out;
}

function parseHighlights(raw: string[], fail: (s: string) => void): Highlight[] {
    const out: Highlight[] = [];
    for (const h of raw) {
        const color = h[0] as ArrowColor;
        const square = h.slice(1);
        if (!COLORS.has(color) || !isSquare(square))
            fail(`bad highlight "${h}" (expected like Gd5)`);
        else out.push({ square, color });
    }
    return out;
}

function strings(v: unknown): string[] {
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function clean(s: string | null): string | null {
    const t = s?.replace(/\s+/g, " ").trim();
    return t ? t : null;
}

function splitList(s: string): string[] {
    return s
        .split("|")
        .map((x) => x.trim())
        .filter(Boolean);
}

export function slugify(s: string): string {
    return s
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
}

// --- CLI ---------------------------------------------------------------------------------------

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const { openings, catalog, puzzles, errors } = buildAll();
    if (errors.length > 0) {
        console.error(`content build: ${errors.length} error(s)\n  ${errors.join("\n  ")}`);
        process.exit(1);
    }
    const out = join(ROOT, "generated");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "openings.json"), JSON.stringify(openings));
    writeFileSync(join(out, "catalog.json"), JSON.stringify(catalog));
    writeFileSync(join(out, "puzzles.json"), JSON.stringify(puzzles));
    mkdirSync(join(out, "app"), { recursive: true });
    writeFileSync(join(out, "app", "openings.json"), JSON.stringify(toAppOpenings(openings)));
    writeFileSync(join(out, "app", "puzzles.json"), JSON.stringify(toAppPuzzles(puzzles)));
    const lineCount = openings.reduce((n, o) => n + o.lines.length, 0);
    const puzzleCount = Object.values(puzzles).flat().length;
    console.log(
        `content build: ${openings.length} openings, ${lineCount} lines, ` +
            `${puzzleCount} puzzles, ${catalog.length} catalog positions`,
    );
}
