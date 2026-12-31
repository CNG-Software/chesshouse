// The Analysis board's memory: the position and its moves last while the browser tab is open
// (sessionStorage `chesshouse.analysis`), so a reload or a visit to a lesson doesn't lose them.
// Never localStorage, never the account, and never a picture. Only the starting position and the
// moves (UCI) are kept. Reading replays them through the rules, and anything that doesn't fit is
// ignored: the board then starts afresh.
import { newGame, positionProblem, type MoveInput } from "@chesshouse/shared/chess";
import { freshAnalysis, playMove, stepTo, type Analysis } from "@/lib/analysis";

const KEY = "chesshouse.analysis";
const VERSION = 1;

export type AnalysisSession = { analysis: Analysis; orientation: "white" | "black" };

export function saveSession({ analysis, orientation }: AnalysisSession): void {
    const { start, moves, at } = analysis;
    const saved = { v: VERSION, start, moves: moves.map((m) => m.uci), at, orientation };
    try {
        sessionStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
        // storage blocked or full: the board still works, it just isn't remembered
    }
}

// Null when nothing usable is saved. Browser only: call it after mount.
export function readSession(): AnalysisSession | null {
    try {
        return parseSession(JSON.parse(sessionStorage.getItem(KEY) ?? "null"));
    } catch {
        return null;
    }
}

function parseSession(raw: unknown): AnalysisSession | null {
    if (typeof raw !== "object" || raw === null) return null;
    const { v, start, moves, at, orientation } = raw as Record<string, unknown>;
    if (v !== VERSION || typeof start !== "string" || !Array.isArray(moves)) return null;
    if (orientation !== "white" && orientation !== "black") return null;
    if (typeof at !== "number" || !Number.isInteger(at)) return null;
    newGame(start); // throws on a malformed FEN, which positionProblem doesn't expect
    if (positionProblem(start)) return null;
    let analysis = freshAnalysis(start);
    for (const uci of moves) {
        const next = typeof uci === "string" ? playMove(analysis, inputOf(uci)) : null;
        if (!next) return null;
        analysis = next;
    }
    return { analysis: stepTo(analysis, at), orientation };
}

const inputOf = (uci: string): MoveInput => ({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: (uci[4] || undefined) as MoveInput["promotion"],
});
