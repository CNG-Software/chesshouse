// The Analysis board's rules: a starting position (the usual one, a diagram's, or one set up by
// hand) and one line of moves played from it, with a place in it. Pure, and the REFERENCE: the
// iPhone app's Analysis/AnalysisLine.swift reproduces it from fixtures/analysis-vectors.json.
import {
    START_FEN,
    endState,
    newGame,
    trySan,
    tryMove,
    type MoveInput,
    type PositionProblem,
} from "@chesshouse/shared/chess";

export type Played = { san: string; uci: string; fen: string }; // fen: after the move
// `at`: how many of the moves are on the board. The rest stay ahead until another move is played.
export type Analysis = { start: string; moves: Played[]; at: number };

export const freshAnalysis = (start: string = START_FEN): Analysis => ({ start, moves: [], at: 0 });

export const fenAt = (a: Analysis, at: number = a.at): string => a.moves[at - 1]?.fen ?? a.start;

export const stepTo = (a: Analysis, at: number): Analysis => ({
    ...a,
    at: Math.max(0, Math.min(a.moves.length, at)),
});

// Plays a move from the position on the board; null when it's illegal. The move already next in
// the line only steps forward; any other replaces what was ahead.
export function playMove(a: Analysis, input: MoveInput): Analysis | null {
    const applied = tryMove(newGame(fenAt(a)), input);
    if (!applied) return null;
    if (a.moves[a.at]?.uci === applied.uci) return stepTo(a, a.at + 1);
    const move = { san: applied.san, uci: applied.uci, fen: applied.fenAfter };
    const moves = [...a.moves.slice(0, a.at), move];
    return { ...a, moves, at: moves.length };
}

// A whole line from the usual starting position (a named opening), shown at its end. Stops at a
// move that can't be played.
export function analysisOf(sans: string[]): Analysis {
    const game = newGame();
    const moves: Played[] = [];
    for (const san of sans) {
        const a = trySan(game, san);
        if (!a) break;
        moves.push({ san: a.san, uci: a.uci, fen: a.fenAfter });
    }
    return { start: START_FEN, moves, at: moves.length };
}

// "checkmate" or "stalemate" when the side to move has no move, else null.
export function endOf(fen: string): "checkmate" | "stalemate" | null {
    const end = endState(newGame(fen));
    if (!end.over) return null;
    return end.reason === "checkmate" || end.reason === "stalemate" ? end.reason : null;
}

// Why "Use this position" is off, in the check screen's words. The same text on the iPhone.
export const PROBLEM_TEXT: Record<PositionProblem, string> = {
    noWhiteKing: "White needs a king.",
    noBlackKing: "Black needs a king.",
    twoWhiteKings: "White has more than one king.",
    twoBlackKings: "Black has more than one king.",
    endRankPawn: "A pawn can't stand on the first or last rank.",
    tooManyWhite: "White has too many pieces or pawns.",
    tooManyBlack: "Black has too many pieces or pawns.",
    kingsTouch: "The kings can't stand next to each other.",
    bothInCheck: "Both kings are in check.",
    whiteInCheck: "White is in check, so it must be White's move.",
    blackInCheck: "Black is in check, so it must be Black's move.",
};
