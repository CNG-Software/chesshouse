// The ONE place chess rules are called. The client uses it for optimistic UI;
// apps/game uses it as the authority. Never import chess.js anywhere else.
import { Chess } from "chess.js";

export type Color = "white" | "black";

export type MoveInput = { from: string; to: string; promotion?: "q" | "r" | "b" | "n" };

export type AppliedMove = { san: string; uci: string; fenAfter: string };

export type GameEnd = { over: false } | { over: true; result: Color | "draw"; reason: string };

export function newGame(fen?: string): Chess {
    return new Chess(fen);
}

export function turnOf(game: Chess): Color {
    return game.turn() === "w" ? "white" : "black";
}

// Target squares the piece on `from` can legally move to (UI move hints).
export function legalTargets(game: Chess, from: string): string[] {
    try {
        return game.moves({ square: from as never, verbose: true }).map((m) => m.to);
    } catch {
        return [];
    }
}

// True if moving from -> to is a pawn reaching the last rank (the UI must ask for a piece).
export function isPromotion(game: Chess, from: string, to: string): boolean {
    return game
        .moves({ square: from as never, verbose: true })
        .some((m) => m.to === to && m.promotion !== undefined);
}

// Returns null for an illegal move instead of throwing (chess.js throws).
export function tryMove(game: Chess, input: MoveInput): AppliedMove | null {
    try {
        const move = game.move(input);
        return {
            san: move.san,
            uci: `${move.from}${move.to}${move.promotion ?? ""}`,
            fenAfter: game.fen(),
        };
    } catch {
        return null;
    }
}

export function endState(game: Chess): GameEnd {
    if (game.isCheckmate()) {
        // The side to move is mated, so the other side won.
        const winner: Color = turnOf(game) === "white" ? "black" : "white";
        return { over: true, result: winner, reason: "checkmate" };
    }
    if (game.isStalemate()) return { over: true, result: "draw", reason: "stalemate" };
    if (game.isInsufficientMaterial()) {
        return { over: true, result: "draw", reason: "insufficient_material" };
    }
    if (game.isThreefoldRepetition()) return { over: true, result: "draw", reason: "threefold" };
    if (game.isDraw()) return { over: true, result: "draw", reason: "fifty_move" };
    return { over: false };
}
