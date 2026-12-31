// The position editor's rules (check a read diagram, or set a position up by hand): the 64 squares
// as they're changed, which of them still need checking, the side to move and the castling rights.
// Pure and without React. What makes a position possible is chess, so it comes from
// packages/shared/src/chess.ts.
import type { BoardRead } from "@chesshouse/scan";
import { SURE } from "@chesshouse/scan";
import {
    START_FEN,
    fenOf,
    positionProblem,
    possibleCastling,
    type Color,
    type PositionProblem,
} from "@chesshouse/shared/chess";

// FEN's letters: capitals are White's. Rows as the palette shows them.
export const PIECES = {
    white: ["K", "Q", "R", "B", "N", "P"],
    black: ["k", "q", "r", "b", "n", "p"],
} as const;
export const EMPTY = "";

const NAMES: Record<string, string> = {
    k: "king",
    q: "queen",
    r: "rook",
    b: "bishop",
    n: "knight",
    p: "pawn",
};
export const pieceName = (piece: string): string =>
    piece === EMPTY
        ? "empty"
        : `${piece === piece.toLowerCase() ? "black" : "white"} ${NAMES[piece.toLowerCase()]}`;

export type Draft = {
    squares: string[]; // a8, b8 ... h1, as in a FEN: a piece's letter, or EMPTY
    unsure: boolean[]; // the squares still marked for checking, in the same order
    turn: Color;
    // The castling rights switched off, of "KQkq". The rest are on wherever the pieces allow them,
    // also when a king or rook is put back home later.
    off: string;
    orientation: Color; // whose side is at the bottom
};

const NONE: boolean[] = Array<boolean>(64).fill(false);

export const squareName = (i: number): string => `${"abcdefgh"[i % 8]}${8 - (i >> 3)}`;

export function squaresOf(placement: string): string[] {
    return [...placement].flatMap((c) =>
        c === "/" ? [] : /\d/.test(c) ? Array<string>(Number(c)).fill(EMPTY) : [c],
    );
}

export function placementOf(squares: string[]): string {
    const rows = Array.from({ length: 8 }, (_, r) =>
        squares
            .slice(r * 8, r * 8 + 8)
            .map((p) => p || "1")
            .join(""),
    );
    return rows.join("/").replace(/1+/g, (run) => String(run.length));
}

// White to move, unless Black is in check and so must be.
export const likelyTurn = (placement: string): Color =>
    positionProblem(fenOf(placement, "white")) === "blackInCheck" ? "black" : "white";

export function draftOfRead(read: BoardRead): Draft {
    return {
        squares: squaresOf(read.placement),
        unsure: read.sure.map((s) => s < SURE),
        turn: likelyTurn(read.placement),
        off: "",
        orientation: read.fromBlack ? "black" : "white",
    };
}

export function draftOfFen(fen: string, orientation: Color = "white"): Draft {
    const [placement = "", turn, castling = ""] = fen.split(" ");
    return {
        squares: squaresOf(placement),
        unsure: NONE,
        turn: turn === "b" ? "black" : "white",
        off: [...possibleCastling(placement)].filter((r) => !castling.includes(r)).join(""),
        orientation,
    };
}

export const emptyDraft = (): Draft => draftOfFen("8/8/8/8/8/8/8/8 w - - 0 1");

// Puts a piece (or EMPTY) on a square, which is then no longer marked.
export function setSquare(d: Draft, i: number, piece: string): Draft {
    return { ...checked(d, i), squares: d.squares.map((p, j) => (j === i ? piece : p)) };
}

// The user has looked at a square.
export function checked(d: Draft, i: number): Draft {
    if (!d.unsure[i]) return d;
    return { ...d, unsure: d.unsure.map((u, j) => u && j !== i) };
}

export const toCheck = (d: Draft): number => d.unsure.filter(Boolean).length;

// The diagram was printed from the other side: every piece stays where it is on the screen, and
// the squares get their right names.
export function turnedAround(d: Draft): Draft {
    return {
        ...d,
        squares: [...d.squares].reverse(),
        unsure: [...d.unsure].reverse(),
        orientation: other(d.orientation),
    };
}

// Without a picture to keep to, the board is simply seen from the other side.
export const flipped = (d: Draft): Draft => ({ ...d, orientation: other(d.orientation) });

const other = (side: Color): Color => (side === "white" ? "black" : "white");

export const cleared = (d: Draft): Draft => ({ ...emptyDraft(), orientation: d.orientation });

export const usualStart = (d: Draft): Draft => draftOfFen(START_FEN, d.orientation);

// The castling rights to offer, in FEN order, and whether each is on.
export function castlingOf(d: Draft): { right: string; on: boolean }[] {
    return [...possibleCastling(placementOf(d.squares))].map((right) => ({
        right,
        on: !d.off.includes(right),
    }));
}

export const toggleCastling = (d: Draft, right: string): Draft => ({
    ...d,
    off: d.off.includes(right) ? d.off.replace(right, "") : d.off + right,
});

export function fenOfDraft(d: Draft): string {
    const on = [..."KQkq"].filter((r) => !d.off.includes(r)).join("");
    return fenOf(placementOf(d.squares), d.turn, on);
}

export const problemOf = (d: Draft): PositionProblem | null => positionProblem(fenOfDraft(d));
