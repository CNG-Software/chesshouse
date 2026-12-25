// Pure: how good a played move was, from the cloud evaluations of the positions before and after
// it (lib/cloud-eval.ts). The REFERENCE: the iPhone app's Games/MoveVerdict.swift reproduces it
// from the "moveVerdict" parity vectors (fixtures/progress-vectors.json). No chess rules here.
import type { CloudEval, EvalLine } from "./cloud-eval";

export type Verdict = "book" | "best" | "good" | "inaccuracy" | "mistake" | "blunder";

// The winning chance (0..1) a line gives `side`: 1 / (1 + e^(-0.00368 * cp)) from that side's
// view; a mate for `side` is 1, a mate against it is 0. Lines are from White's view (cloud-eval).
export function winChance(line: EvalLine, side: "white" | "black"): number {
    if (line.mate !== undefined) {
        const whiteMates = line.mate > 0;
        return whiteMates === (side === "white") ? 1 : 0;
    }
    const cp = line.cp ?? 0;
    return 1 / (1 + Math.exp(-K * (side === "white" ? cp : -cp)));
}

const K = 0.00368;

// The played move's chance: its own entry in before.lines, else the best line of `after`.
function playedChance(input: {
    before: CloudEval | null;
    after: CloudEval | null;
    playedUci: string;
    mover: "white" | "black";
}): number | null {
    const own = input.before?.lines.find((l) => l.ucis[0] === input.playedUci);
    if (own) return winChance(own, input.mover);
    const next = input.after?.lines[0];
    return next ? winChance(next, input.mover) : null;
}

// How much winning chance the mover lost: the best line's chance minus the played move's, the
// played move's taken from its own entry in `before.lines` (same search, so comparable) or else
// from the best line of `after` (the position it led to). Bands: >= 0.15 blunder, >= 0.10 mistake, >= 0.05 inaccuracy, else good;
// "best" when the played move is the first move of before.lines[0]; "book" whenever `book`
// (in our line, or the position after it is a named opening) whatever the evaluations say.
// null when it can't be told (no `before`, or the played move's value is unknown).
export function verdict(input: {
    before: CloudEval | null; // the position the move was played from
    after: CloudEval | null; // the position it led to
    playedUci: string; // standard UCI
    mover: "white" | "black";
    book: boolean;
}): Verdict | null {
    if (input.book) return "book";
    const best = input.before?.lines[0];
    if (!best) return null;
    if (best.ucis[0] === input.playedUci) return "best";
    const lost = chanceLost(input);
    if (lost === null) return null;
    if (lost >= 0.15) return "blunder";
    if (lost >= 0.1) return "mistake";
    if (lost >= 0.05) return "inaccuracy";
    return "good";
}

// The drop itself (0..1, never negative), or null when unknown. For "Better was …" wording.
export function chanceLost(input: {
    before: CloudEval | null;
    after: CloudEval | null;
    playedUci: string;
    mover: "white" | "black";
}): number | null {
    const best = input.before?.lines[0];
    if (!best) return null;
    const played = playedChance(input);
    if (played === null) return null;
    return Math.max(0, winChance(best, input.mover) - played);
}

// An evaluation, short, from White's view: "+0.3", "−1.1" (U+2212 minus), "0.0"; a mate is "#4"
// (White mates in 4) or "#−2" (Black mates in 2). Screen readers get words from the caller.
export function evalText(line: EvalLine): string {
    if (line.mate !== undefined) return `#${line.mate < 0 ? "\u2212" : ""}${Math.abs(line.mate)}`;
    const cp = line.cp ?? 0;
    // Tenths of a pawn, half away from zero (|cp| / 10 is exact for whole centipawns).
    const tenths = Math.floor(Math.abs(cp) / 10 + 0.5);
    if (tenths === 0) return "0.0";
    return `${cp > 0 ? "+" : "\u2212"}${Math.floor(tenths / 10)}.${tenths % 10}`;
}
