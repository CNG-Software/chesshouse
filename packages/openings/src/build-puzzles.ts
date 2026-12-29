// The puzzles' content build: data/puzzles/puzzles.tsv -> Puzzle[] for every opening, with every
// move played through the shared rules module. Called from buildAll() (src/build.ts), which
// writes generated/puzzles.json and, with every legal learner move, generated/app/puzzles.json.
// scripts/fetch-puzzles.ts writes the file and uses buildPuzzle() to test a puzzle before
// choosing it.
import { isDeepStrictEqual } from "node:util";
import {
    epdOf,
    legalUcis,
    matingUcis,
    newGame,
    tryMove,
    type MoveInput,
} from "@chesshouse/shared/chess";
import { ideaOf } from "./puzzle-themes";
import {
    PUZZLE_LEVELS,
    PUZZLES_PER_LEVEL,
    type Opening,
    type Puzzle,
    type PuzzleLevel,
    type PuzzleStep,
    type Side,
} from "./types";

export const PUZZLE_COLUMNS = "id slug level rating fen moves themes gameUrl".split(" ");

export type PuzzleRow = {
    id: string;
    slug: string;
    level: string;
    rating: number;
    fen: string; // before the opponent's move
    moves: string; // UCI, space separated, the opponent's first
    themes: string; // Lichess's, space separated
    gameUrl: string;
};

export function levelOf(rating: number): PuzzleLevel {
    return rating < 1200 ? "easy" : rating < 1600 ? "medium" : "hard";
}

export function parsePuzzleRows(tsv: string, errors: string[]): PuzzleRow[] {
    const [header, ...lines] = tsv.trimEnd().split("\n");
    if (header !== PUZZLE_COLUMNS.join("\t")) errors.push("puzzles.tsv: wrong header row");
    const rows: PuzzleRow[] = [];
    for (const line of lines) {
        const cells = line.split("\t");
        if (cells.length !== PUZZLE_COLUMNS.length || cells.some((c) => !c)) {
            errors.push(`puzzles.tsv: malformed row "${line}"`);
            continue;
        }
        const [id, slug, level, rating, fen, moves, themes, gameUrl] = cells as [
            string,
            string,
            string,
            string,
            string,
            string,
            string,
            string,
        ];
        rows.push({ id, slug, level, rating: Number(rating), fen, moves, themes, gameUrl });
    }
    return rows;
}

const inputOf = (uci: string): MoveInput => ({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: (uci[4] as MoveInput["promotion"]) ?? undefined,
});

// One row into a puzzle for the learner's side, with the theme that named its idea, or what is
// wrong with it.
export function buildPuzzle(
    row: PuzzleRow,
    side: Side,
): { puzzle: Puzzle; theme: string } | { error: string } {
    if (!/^[A-Za-z0-9]{5}$/.test(row.id)) return { error: "malformed id" };
    if (!Number.isInteger(row.rating)) return { error: "the rating isn't a whole number" };
    const level = levelOf(row.rating);
    if (row.level !== level) return { error: `rated ${row.rating}, so its level is ${level}` };
    if (!/^https:\/\/lichess\.org\/[A-Za-z0-9]{8}(\/black)?(#\d+)?$/.test(row.gameUrl)) {
        return { error: `bad game link ${row.gameUrl}` };
    }
    let game: ReturnType<typeof newGame>;
    try {
        game = newGame(row.fen);
    } catch {
        return { error: `invalid position ${row.fen}` };
    }
    const moves = row.moves.split(" ");
    if (moves.length % 2 !== 0) {
        return { error: "needs an even number of moves: the opponent's first, the learner's last" };
    }
    const opponent: Side = side === "white" ? "black" : "white";
    if (row.fen.split(" ")[1] !== opponent[0]) {
        return { error: `wrong side: the learner plays ${side}` };
    }

    const steps: PuzzleStep[] = [];
    for (const [i, uci] of moves.entries()) {
        if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return { error: `malformed move ${uci}` };
        const fenBefore = game.fen();
        const applied = tryMove(game, inputOf(uci));
        if (!applied || applied.uci !== uci) return { error: `illegal move ${uci}` };
        // Before the last move the app takes only the solution's move, so a checkmate that was
        // already there would be a right answer called wrong.
        if (i % 2 === 1 && i < moves.length - 1 && matingUcis(fenBefore).length > 0) {
            return { error: `a checkmate before the last move, instead of ${uci}` };
        }
        const { san, fenAfter } = applied;
        steps.push({ san, uci, color: i % 2 === 0 ? opponent : side, fenBefore, fenAfter });
    }
    const last = steps[steps.length - 1]!;
    if (last.san.endsWith("#")) last.mates = matingUcis(last.fenBefore);

    const named = ideaOf(row.themes.split(" "), steps, side);
    if (!named)
        return { error: `no idea: none of its themes says what it teaches (${row.themes})` };
    const { id, slug, rating, gameUrl } = row;
    return {
        puzzle: { id, slug, level, rating, idea: named.idea, gameUrl, steps },
        theme: named.theme,
    };
}

// The position the learner solves, for finding repeats.
export const puzzlePosition = (p: Puzzle): string => epdOf(p.steps[0]!.fenAfter);

export function buildPuzzles(
    tsv: string,
    openings: Pick<Opening, "slug" | "side">[],
    errors: string[],
): Record<string, Puzzle[]> {
    const sides = new Map(openings.map((o) => [o.slug, o.side]));
    const out: Record<string, Puzzle[]> = Object.fromEntries(openings.map((o) => [o.slug, []]));
    const ids = new Set<string>();
    const positions = new Map<string, string>();
    for (const row of parsePuzzleRows(tsv, errors)) {
        const fail = (msg: string) => errors.push(`puzzle ${row.id} (${row.slug}): ${msg}`);
        const side = sides.get(row.slug);
        if (!side) {
            fail("unknown opening");
            continue;
        }
        const built = buildPuzzle(row, side);
        if ("error" in built) {
            fail(built.error);
            continue;
        }
        const position = puzzlePosition(built.puzzle);
        if (ids.has(row.id)) fail("duplicate id");
        else if (positions.has(position)) {
            fail(`duplicate position, the same as ${positions.get(position)}`);
        }
        ids.add(row.id);
        positions.set(position, row.id);
        out[row.slug]!.push(built.puzzle);
    }
    for (const [slug, puzzles] of Object.entries(out)) {
        puzzles.sort((a, b) => a.rating - b.rating || (a.id < b.id ? -1 : 1));
        for (const level of PUZZLE_LEVELS) {
            const n = puzzles.filter((p) => p.level === level).length;
            if (n !== PUZZLES_PER_LEVEL) {
                errors.push(
                    `puzzles for ${slug}: ${n} ${level} ones, expected ${PUZZLES_PER_LEVEL}`,
                );
            }
        }
    }
    return out;
}

// --- The iOS app's copy -------------------------------------------------------------------------

// The step's checkmates other than its own move, played out, since the app never plays a move
// itself. undefined when there are none.
function otherMates(s: PuzzleStep): PuzzleStep["otherMates"] {
    const others = (s.mates ?? []).filter((uci) => uci !== s.uci);
    if (others.length === 0) return undefined;
    return Object.fromEntries(
        others.map((uci) => {
            const { san, fenAfter } = tryMove(newGame(s.fenBefore), inputOf(uci))!;
            return [uci, { san, fenAfter }];
        }),
    );
}

// The same puzzles, plus `legal` on every learner step, as in the lessons (src/app-json.ts), and
// `otherMates` where there is more than one checkmate.
export function toAppPuzzles(puzzles: Record<string, Puzzle[]>): Record<string, Puzzle[]> {
    return Object.fromEntries(
        Object.entries(puzzles).map(([slug, list]) => [
            slug,
            list.map((p) => ({
                ...p,
                steps: p.steps.map((s, i) => {
                    if (i % 2 === 0) return s;
                    const others = otherMates(s);
                    return {
                        ...s,
                        legal: legalUcis(s.fenBefore),
                        ...(others && { otherMates: others }),
                    };
                }),
            })),
        ]),
    );
}

// What check-openings asserts about the built puzzles. `app`: the iPhone's copy, which carries
// every legal move on the learner's steps; the site's carries none.
export function puzzleJsonProblems(puzzles: Record<string, Puzzle[]>, app: boolean): string[] {
    const problems: string[] = [];
    const same = (a: string[] | undefined, b: string[]) => a?.join(" ") === b.join(" ");
    for (const p of Object.values(puzzles).flat()) {
        if (!p.idea) problems.push(`${p.id}: no idea`);
        for (const [i, s] of p.steps.entries()) {
            const at = `${p.id}, step ${i} (${s.san})`;
            if (app && i % 2 === 1) {
                if (!s.legal?.includes(s.uci)) problems.push(`${at}: legal lacks its own move`);
                else if (!same(s.legal, legalUcis(s.fenBefore))) {
                    problems.push(`${at}: legal isn't every legal move`);
                }
            } else if ("legal" in s) problems.push(`${at}: shouldn't carry legal moves`);
            if (i === p.steps.length - 1 && s.san.endsWith("#")) {
                if (!s.mates?.includes(s.uci)) problems.push(`${at}: mates lacks its own move`);
                else if (!same(s.mates, matingUcis(s.fenBefore))) {
                    problems.push(`${at}: mates isn't every checkmate`);
                }
            } else if ("mates" in s) problems.push(`${at}: shouldn't carry mates`);
            if (!isDeepStrictEqual(s.otherMates, app ? otherMates(s) : undefined)) {
                problems.push(`${at}: otherMates isn't every other checkmate, played out`);
            }
        }
    }
    return problems;
}
