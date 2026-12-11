// Repertoire drill (docs/decisions/learning.md): the opponent picks one of the learner's starred
// lines, and the learner has to recognise it. Pure functions, tested by scripts/check-progress.ts.
import type { Line } from "@chesshouse/openings";
import { statusOf, type ProgressState } from "./progress";

export type DrillTarget = { key: string; slug: string; openingName: string; line: Line };

// How likely a line is to be picked: due lines most, then lines never drilled, then the rest;
// a line that went wrong last time gets a boost.
export function lineWeight(state: ProgressState, key: string, now: Date): number {
    const p = state.lines[key];
    const kind = statusOf(p, now).kind;
    const base = kind === "due" ? 4 : kind === "new" ? 2 : 1;
    const shaky = p?.lastDrill && (p.lastDrill.mistakes > 0 || p.lastDrill.revealed > 0);
    return base + (shaky ? 2 : 0);
}

// A weighted random pick. `rand` returns [0, 1). The previous round's line is skipped when
// there is any other choice.
export function pickLine<T extends { key: string }>(
    cands: T[],
    state: ProgressState,
    now: Date,
    rand: () => number,
    avoidKey?: string,
): T | null {
    const pool = cands.length > 1 ? cands.filter((c) => c.key !== avoidKey) : cands;
    if (pool.length === 0) return null;
    const weights = pool.map((c) => lineWeight(state, c.key, now));
    let r = rand() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) {
        r -= weights[i]!;
        if (r < 0) return pool[i]!;
    }
    return pool[pool.length - 1]!;
}

// The candidate line that continues the moves played so far (uci) with `uci`, or null if no
// starred line does: then the move is a mistake.
export function continuation<T extends { line: Pick<Line, "steps"> }>(
    cands: T[],
    played: string[],
    uci: string,
): T | null {
    return (
        cands.find(
            (c) =>
                c.line.steps[played.length]?.uci === uci &&
                played.every((u, i) => c.line.steps[i]?.uci === u),
        ) ?? null
    );
}
