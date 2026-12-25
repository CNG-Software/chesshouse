// Replays a recorded game's SAN moves into positions, for the game viewer ("Your games").
// Pure, and the REFERENCE: the iPhone app's Games/GameReplay.swift reproduces it from the
// "replay" parity vectors (fixtures/progress-vectors.json). Chess rules come only from
// @chesshouse/shared (non-negotiable 6).
import { newGame, tryMove, trySan, uciSquares } from "@chesshouse/shared/chess";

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

// A line of standard UCI moves from `fen` as SAN (with check and mate signs, as chess.js writes
// them), for showing Lichess's evaluation lines; null as soon as one can't be played.
export function line(fen: string, ucis: string[]): string[] | null {
    let game: ReturnType<typeof newGame>;
    try {
        game = newGame(fen);
    } catch {
        return null;
    }
    const sans: string[] = [];
    for (const uci of ucis) {
        if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
        const { from, to } = uciSquares(uci);
        const promotion = uci[4] as "q" | "r" | "b" | "n" | undefined;
        const move = tryMove(game, promotion ? { from, to, promotion } : { from, to });
        if (!move || move.uci !== uci) return null; // chess.js ignores a stray promotion letter
        sans.push(move.san);
    }
    return sans;
}

// Which position stands for a game on its row in the list, as a number of plies played (0 is the
// starting position, `total` the final one): the one just after the move that left our line
// (`leftPly`, that move's 0-based index), else the game's deepest named position (`namedPly`,
// 1-based, as openingOf gives it), else the final position. Never past `total`.
export function thumbPly(total: number, leftPly: number | null, namedPly: number | null): number {
    const ply = leftPly !== null ? leftPly + 1 : (namedPly ?? total);
    return Math.min(ply, total);
}
