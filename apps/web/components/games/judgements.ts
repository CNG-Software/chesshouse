// Pure helpers for the game viewer: the judgement on each move (lib/move-verdict.ts, with the
// words and glyphs for it), and how far into the game Lichess's evaluations reach. They usually
// stop around move 8 to 10, so the page says where, and never that the rest was clean.
// Tested by scripts/check-progress.ts, also on mutated copies, so the imports are relative and
// bring no React.
import type { CloudEval } from "../../lib/cloud-eval";
import type { Color } from "../../lib/game-insights";
import { line as sanLine, type ReplayPly } from "../../lib/game-replay";
import { evalText, verdict as moveVerdict, type Verdict } from "../../lib/move-verdict";
import { nameKey, type NameMap } from "../../lib/opening-names";

// The opening's look-ups stop after this many positions in a row without an evaluation.
export const SWEEP_MISSES = 3;

// What can be said about a position's evaluation ("none": Lichess has answered that it has none).
export type EvalStatus = "ready" | "none" | "loading" | "paused" | "offline" | "failed";

// The evaluations as far as they're known (use-evals.ts).
export type Evals = {
    get: (fen: string) => CloudEval | null | undefined; // undefined: not known (yet)
    status: (fen: string) => EvalStatus;
    sweeping: boolean; // the opening's look-ups are still running (or waiting out a pause)
};

const moveNo = (ply: number) => Math.floor(ply / 2) + 1; // as game-text.tsx

// What a move was worth, and for a mistake or blunder what was better (evaluations from White's
// point of view, like the evaluation bar and the top moves: a Black blunder reads "−0.2 instead
// of +1.1").
export type Judgement = {
    verdict: Verdict;
    better?: { san: string; best: string; played: string };
};

// The verdicts "Previous mistake" and "Next mistake" stop at, and the graph marks.
export type Slip = "inaccuracy" | "mistake" | "blunder";

export const GLYPH: Partial<Record<Verdict, string>> = {
    inaccuracy: "?!",
    mistake: "?",
    blunder: "??",
};

export const VERDICT_WORD: Record<Verdict, string> = {
    book: "Book",
    best: "Best",
    good: "Good",
    inaccuracy: "Inaccuracy",
    mistake: "Mistake",
    blunder: "Blunder",
};

export const slipOf = (j: Judgement | null | undefined): Slip | null =>
    j?.verdict === "inaccuracy" || j?.verdict === "mistake" || j?.verdict === "blunder"
        ? j.verdict
        : null;

// Whether `side` played ply i (0-based).
export const playedBy = (i: number, side: Color) => (i % 2 === 0) === (side === "white");

// The judgement on ply i (0-based): book when it's in our line (inBook: plies from the start on
// it) or the position after it is named in the catalog; otherwise from the cloud evaluations of
// the positions before and after it, or null while they (or the catalog) aren't known.
export function judge(
    i: number,
    plies: ReplayPly[],
    fens: string[],
    evals: Evals,
    names: NameMap | null | undefined,
    inBook: number,
): Judgement | null {
    const p = plies[i]!;
    if (i < inBook) return { verdict: "book" };
    if (names === undefined) return null; // it may still turn out to be book
    if (names && Object.hasOwn(names, nameKey(p.fen))) return { verdict: "book" };
    const before = evals.get(fens[i]!);
    if (!before) return null;
    const after = evals.get(p.fen) ?? null;
    const mover = i % 2 === 0 ? "white" : "black";
    const w = moveVerdict({ before, after, playedUci: p.uci, mover, book: false });
    if (!w) return null;
    if (w !== "mistake" && w !== "blunder") return { verdict: w };
    const top = before.lines[0];
    const played = before.lines.find((l) => l.ucis[0] === p.uci) ?? after?.lines[0];
    const san = top?.ucis[0] ? safeLine(fens[i]!, [top.ucis[0]])?.[0] : undefined;
    if (!top || !played || !san) return { verdict: w };
    return {
        verdict: w,
        better: { san, best: evalText(top), played: evalText(played) },
    };
}

// A line of UCI moves as SAN, or null when it can't be played.
export function safeLine(fen: string, ucis: string[]): string[] | null {
    try {
        return sanLine(fen, ucis);
    } catch {
        return null;
    }
}

// What can be said about how far the evaluations reach. Everything is read from answers Lichess
// has given (an evaluation, or a 404). Until the opening's look-ups are done it only says what they
// are waiting for: a position that is loading, paused, offline or failed is never taken for one
// without an evaluation, and one looked up out of turn (the game's end) proves nothing.
export function coverage({
    fens,
    evals,
    swept,
    over,
}: {
    fens: string[]; // the position after each number of plies
    evals: Evals;
    swept: number; // how many of them are looked up when the viewer opens
    over: boolean; // the last position is checkmate or stalemate: nothing to evaluate there
}): { note: string | null; settled: boolean } {
    const total = fens.length - 1;
    const answer = (p: number) => evals.get(fens[p]!);
    let last = total;
    while (last >= 0 && !answer(last)) last--;

    const open = unanswered(fens.slice(0, swept).map((_, p) => answer(p)));
    if (open !== null) {
        const status = evals.status(fens[open]!);
        const why =
            status === "offline" || status === "paused"
                ? status
                : evals.sweeping
                  ? "loading"
                  : "failed";
        return { note: WAITING[why], settled: false };
    }

    const next = Array.from({ length: Math.min(SWEEP_MISSES, total - last) }, (_, k) =>
        answer(last + 1 + k),
    );
    const ended = next.length > 0 && next.every((e) => e === null);
    let note: string | null = null;
    if (ended && !(over && last === total - 1)) {
        note =
            last > 0
                ? `Lichess has no evaluations after move ${Math.ceil(last / 2)}.`
                : "Lichess has no evaluations for this game.";
    } else if (
        !ended &&
        total >= swept &&
        fens.slice(0, swept).every((f) => evals.get(f) !== undefined)
    ) {
        note = `Looked up to move ${Math.floor((swept - 1) / 2)} first, the rest as you go.`;
    }
    return { note, settled: last > 0 };
}

const WAITING = {
    loading: "Looking up evaluations…",
    paused: "Evaluations paused for a minute.",
    offline: "You're offline, so there are no evaluations.",
    failed: "Couldn't look up every move. Step to one to try again.",
};

// The first of the opening's positions still without an answer, or null when the look-ups are
// done: all answered, or SWEEP_MISSES in a row without an evaluation.
function unanswered(answers: (CloudEval | null | undefined)[]): number | null {
    let misses = 0;
    for (const [p, a] of answers.entries()) {
        if (a === undefined) return p;
        misses = a ? 0 : misses + 1;
        if (misses >= SWEEP_MISSES) return null;
    }
    return null;
}

// "No mistakes found up to move 9.": how far the learner's moves have all been judged without a
// slip, or null when there is a slip or their first move has no verdict. It stops at their first
// unjudged move, because a bad move often leads to a position Lichess has never evaluated; when
// that is what happened (Lichess knows the position before it, doesn't list the move, and has
// answered that it has nothing on the position after it), it says so.
export function cleanNote({
    judgements,
    side,
    plies,
    fens,
    evals,
}: {
    judgements: (Judgement | null)[];
    side: Color;
    plies: ReplayPly[];
    fens: string[]; // the position after each number of plies
    evals: Pick<Evals, "get">;
}): string | null {
    if (judgements.some((j, i) => slipOf(j) && playedBy(i, side))) return null;
    const mine = judgements.map((_, i) => i).filter((i) => playedBy(i, side));
    const gap = mine.findIndex((i) => !judgements[i]);
    const lastJudged = mine[(gap < 0 ? mine.length : gap) - 1];
    if (lastJudged === undefined) return null;
    const note = `No mistakes found up to move ${moveNo(lastJudged)}.`;

    const open = gap < 0 ? undefined : mine[gap];
    if (open === undefined) return note;
    const before = evals.get(fens[open]!);
    const listed = before?.lines.some((l) => l.ucis[0] === plies[open]!.uci);
    if (!before || listed || evals.get(fens[open + 1]!) !== null) return note;
    return `${note} Move ${moveNo(open)} isn't among Lichess's top moves, and it has no evaluation.`;
}
