// Replays a recorded game's SAN moves into positions, for the game viewer ("Your games").
// Pure, and the REFERENCE: the iPhone app's Games/GameReplay.swift reproduces it from the
// "replay" parity vectors (fixtures/progress-vectors.json). Chess rules come only from
// @chesshouse/shared (non-negotiable 6).
import { newGame, trySan } from "@chesshouse/shared/chess";

export type ReplayPly = {
    san: string; // as played (from movetext: no + # ! ?)
    uci: string; // e.g. "e2e4", "e7e8q"
    fen: string; // the position after this move
};

// Every move of a game from the starting position, or null as soon as a SAN can't be played.
// SANs are read strictly: only canonical SAN as chess.js writes it (no "0-0", UCI, missing "x" or
// extra disambiguation, no null move "--"), but with or without its check or mate sign
// (movetext strips them). `san` is kept as given.
export function replay(sans: string[]): ReplayPly[] | null {
    const game = newGame();
    const out: ReplayPly[] = [];
    for (const san of sans) {
        const move = trySan(game, san, { strict: true });
        if (!move) return null;
        out.push({ san, uci: move.uci, fen: move.fenAfter });
    }
    return out;
}

// A FEN's piece placement (its first field): what the board draws, and what the Swift twin must
// match (the castling and en-passant fields differ between implementations by design).
export function placement(fen: string): string {
    return fen.split(" ")[0] ?? "";
}
