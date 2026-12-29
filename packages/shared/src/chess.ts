// The ONE place chess rules are called: the content build uses it to prove every authored
// move is legal, and the web app uses it for hints and to check the learner's drill moves.
// Never import chess.js anywhere else.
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

// Every legal move in a position as UCI ("e2e4", "e7e8q"), sorted. The content build ships
// these with the iOS app's lessons, so the app checks a learner's move without chess rules.
export function legalUcis(fen: string): string[] {
    return new Chess(fen)
        .moves({ verbose: true })
        .map((m) => `${m.from}${m.to}${m.promotion ?? ""}`)
        .sort();
}

// Every move that gives checkmate in a position, as sorted UCI. Only moves whose SAN says mate are
// played, which is several times faster than playing them all.
export function matingUcis(fen: string): string[] {
    const game = new Chess(fen);
    return game
        .moves()
        .filter((san) => san.endsWith("#"))
        .map((san) => {
            const m = game.move(san);
            game.undo();
            return `${m.from}${m.to}${m.promotion ?? ""}`;
        })
        .sort();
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

// Plays a move written in SAN ("Nf3", "O-O", "exd5"). Null if illegal in this position.
// `strict` accepts only canonical SAN (no "0-0", long algebraic, missing "x" or extra
// disambiguation) and never the null move "--": the game replay uses it, so its Swift twin
// (Games/GameReplay.swift) only has to match canonical SAN.
export function trySan(
    game: Chess,
    san: string,
    { strict = false }: { strict?: boolean } = {},
): AppliedMove | null {
    if (strict && san.trim() === "--") return null;
    try {
        const move = game.move(san, { strict });
        return {
            san: move.san,
            uci: `${move.from}${move.to}${move.promotion ?? ""}`,
            fenAfter: game.fen(),
        };
    } catch {
        return null;
    }
}

// The position part of a FEN (board, side to move, castling, en passant), without the move
// counters. Two move orders that reach the same position share an EPD, so it's the key for
// "which named opening is this?".
export function epdOf(fen: string): string {
    return fen.split(" ").slice(0, 4).join(" ");
}

// Squares of a move given in UCI ("e2e4" -> e2, e4), for highlighting.
export function uciSquares(uci: string): { from: string; to: string } {
    return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export function isSquare(s: string): boolean {
    return /^[a-h][1-8]$/.test(s);
}
