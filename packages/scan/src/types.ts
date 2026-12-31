// The contract between the reader and the screens. Swift twin: apps/ios/Chesshouse/Scan/.

// A grey picture, 0 (black) to 255 (white), row by row.
export type Gray = { data: Float32Array; width: number; height: number };

export type Point = { x: number; y: number }; // in the picture's pixels

// The board's four outer corners as they lie on the 8x8 squares (not the printed frame around
// them): a8, h8, h1, a1 of a diagram drawn from White's side, i.e. clockwise from the top left of
// the board as it was printed.
export type Quad = [Point, Point, Point, Point];

export type BoardRead = {
    // False when nothing in the picture looks like a board: the placement is then empty, `corners`
    // is a square in the middle, and the screen asks the user to place them (or to set the
    // position up by hand).
    found: boolean;
    corners: Quad;
    // FEN piece placement, already turned so White's side is rank 1.
    placement: string;
    // The diagram was drawn from Black's side (guessed from the pawns), so `placement` was turned.
    fromBlack: boolean;
    // How sure the reader is of each square, 0..1, in the placement's order: a8, b8 ... h1.
    sure: number[];
    // Every square is sure (>= SURE) and each side has exactly one king.
    reliable: boolean;
};

// Below this a square is marked for the user to check.
export const SURE = 0.7;
