"use client";

// The board: drag or tap to move, legal-move hints, promotion picker. Rules come from
// packages/shared/src/chess.ts; the server still decides (an illegal move never sticks).
import { useMemo, useState } from "react";
import { Chessboard } from "react-chessboard";
import { isPromotion, legalTargets, newGame } from "@chesshouse/shared/chess";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

type Promotion = "q" | "r" | "b" | "n";

const BRASS = "oklch(0.78 0.11 80";
const PROMOTIONS: { piece: Promotion; label: string; glyph: [string, string] }[] = [
    { piece: "q", label: "Queen", glyph: ["♕", "♛"] },
    { piece: "r", label: "Rook", glyph: ["♖", "♜"] },
    { piece: "b", label: "Bishop", glyph: ["♗", "♝"] },
    { piece: "n", label: "Knight", glyph: ["♘", "♞"] },
];

export function Board({
    fen,
    orientation,
    interactive,
    lastMove,
    onMove,
}: {
    fen: string;
    orientation: "white" | "black";
    // True only when it's this player's turn in a live game.
    interactive: boolean;
    lastMove: { from: string; to: string } | null;
    onMove: (from: string, to: string, promotion?: Promotion) => boolean;
}) {
    const game = useMemo(() => newGame(fen), [fen]);
    const myLetter = orientation === "white" ? "w" : "b";
    const [selected, setSelected] = useState<string | null>(null);
    const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);

    // A new position (either side moved) clears the selection.
    const [lastFen, setLastFen] = useState(fen);
    if (fen !== lastFen) {
        setLastFen(fen);
        setSelected(null);
    }

    const targets = selected && interactive ? legalTargets(game, selected) : [];

    function attempt(from: string, to: string): boolean {
        if (isPromotion(game, from, to)) {
            setPromotion({ from, to });
            return false;
        }
        return onMove(from, to);
    }

    const squareStyles: Record<string, React.CSSProperties> = {};
    if (lastMove) {
        squareStyles[lastMove.from] = { backgroundColor: `${BRASS} / 28%)` };
        squareStyles[lastMove.to] = { backgroundColor: `${BRASS} / 40%)` };
    }
    if (selected) squareStyles[selected] = { backgroundColor: `${BRASS} / 55%)` };
    for (const square of targets) {
        const capture = Boolean(game.get(square as never));
        squareStyles[square] = {
            ...squareStyles[square],
            background: capture
                ? `radial-gradient(transparent 58%, oklch(0.2 0.03 60 / 45%) 60%)`
                : `radial-gradient(oklch(0.2 0.03 60 / 40%) 22%, transparent 24%)`,
        };
    }

    return (
        <>
            <Chessboard
                options={{
                    position: fen,
                    boardOrientation: orientation,
                    allowDragging: interactive,
                    canDragPiece: ({ piece }) => interactive && piece.pieceType[0] === myLetter,
                    onPieceDrop: ({ sourceSquare, targetSquare }) => {
                        setSelected(null);
                        if (!interactive || !targetSquare) return false;
                        return attempt(sourceSquare, targetSquare);
                    },
                    onSquareClick: ({ square, piece }) => {
                        if (!interactive) return;
                        if (selected && targets.includes(square)) {
                            attempt(selected, square);
                            setSelected(null);
                        } else if (piece?.pieceType[0] === myLetter) {
                            setSelected(square === selected ? null : square);
                        } else {
                            setSelected(null);
                        }
                    },
                    squareStyles,
                    lightSquareStyle: { backgroundColor: "var(--square-light)" },
                    darkSquareStyle: { backgroundColor: "var(--square-dark)" },
                    dropSquareStyle: { boxShadow: `inset 0 0 0 4px ${BRASS} / 80%)` },
                    boardStyle: { borderRadius: "4px", overflow: "hidden" },
                    animationDurationInMs: 180,
                    allowDrawingArrows: true,
                }}
            />
            <Dialog open={promotion !== null} onOpenChange={(open) => !open && setPromotion(null)}>
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle className="font-display text-2xl">Promote to</DialogTitle>
                        <DialogDescription>Choose the piece your pawn becomes.</DialogDescription>
                    </DialogHeader>
                    <div className="grid grid-cols-4 gap-2">
                        {PROMOTIONS.map(({ piece, label, glyph }) => (
                            <button
                                key={piece}
                                type="button"
                                className="flex aspect-square flex-col items-center justify-center rounded-lg bg-square-light text-4xl text-walnut ring-1 ring-border transition hover:ring-2 hover:ring-brass focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass"
                                onClick={() => {
                                    if (promotion) onMove(promotion.from, promotion.to, piece);
                                    setPromotion(null);
                                }}
                                aria-label={label}
                            >
                                {glyph[myLetter === "w" ? 0 : 1]}
                                <span className="text-[10px] font-medium uppercase tracking-wider">
                                    {label}
                                </span>
                            </button>
                        ))}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
