"use client";

// The board: drag or tap to move, legal-move hints, promotion picker, plus the lesson's
// arrows and square highlights. Rules come from packages/shared/src/chess.ts; the caller
// decides whether a legal move is also the *right* one (onMove returns false to refuse it).
import { useEffect, useMemo, useRef, useState } from "react";
import type { Arrow, ArrowColor, Highlight } from "@chesshouse/openings";
import { Chessboard, type PieceRenderObject } from "react-chessboard";
import { isPromotion, legalTargets, newGame } from "@chesshouse/shared/chess";
import { play } from "@/lib/sound";
import { useThemeColor } from "@/lib/theme";
import { PIECE_KEYS, type PieceKey } from "@/lib/theme-config";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

type Promotion = "q" | "r" | "b" | "n";

// The board's highlight colour (--board-highlight) at a given strength. Square styles are
// inline CSS, so they follow the chosen board through CSS variables.
const accent = (pct: number) => `color-mix(in oklch, var(--board-highlight) ${pct}%, transparent)`;
// PGN arrow letters -> board colours. G (our idea) and R (danger) are fixed on purpose: their
// colour carries meaning on every board. Y follows the board's highlight (the drill hint).
const FIXED_ARROWS: Record<Exclude<ArrowColor, "Y">, string> = {
    G: "oklch(0.7 0.16 150 / 88%)",
    R: "oklch(0.6 0.21 25 / 88%)",
    B: "oklch(0.66 0.13 245 / 88%)",
};
const PROMOTIONS: { piece: Promotion; label: string }[] = [
    { piece: "q", label: "Queen" },
    { piece: "r", label: "Rook" },
    { piece: "b", label: "Bishop" },
    { piece: "n", label: "Knight" },
];

// The chosen piece set: each piece is the set's SVG drawn from a CSS variable (app/pieces.css,
// switched by data-pieces on <html>), so changing sets needs no re-render. react-chessboard
// sizes each piece's wrapper to the square (and the drag clone to the dragged node), so the
// image only has to fill it.
function PieceImage({ piece }: { piece: PieceKey }) {
    return (
        <div
            aria-hidden
            className="aspect-square w-full bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: `var(--piece-${piece})` }}
        />
    );
}
const PIECES: PieceRenderObject = Object.fromEntries(
    PIECE_KEYS.map((key) => [key, () => <PieceImage piece={key} />]),
);

export function Board({
    fen,
    orientation,
    interactive,
    lastMove,
    arrows = [],
    highlights = [],
    flash = null,
    anySide = false,
    hints = [],
    onMove = () => false,
}: {
    fen: string;
    orientation: "white" | "black";
    // True when the learner may move a piece of their own colour.
    interactive: boolean;
    lastMove: { from: string; to: string } | null;
    arrows?: Arrow[];
    highlights?: Highlight[];
    // A square to flash red (a wrong drill move), or green (correct).
    flash?: { square: string; good: boolean } | null;
    // Explore mode: whoever is to move may move (both sides are played from one board).
    anySide?: boolean;
    // Squares to mark as suggested destinations, with no piece selected (the landing demo).
    hints?: string[];
    onMove?: (from: string, to: string, promotion?: Promotion) => boolean;
}) {
    const game = useMemo(() => newGame(fen), [fen]);
    // Arrows are SVG attributes, where var() doesn't resolve, so the highlight is read from CSS.
    const highlight = useThemeColor("--board-highlight") ?? "oklch(0.78 0.11 80)";
    const reducedMotion = useReducedMotion();
    const arrowColor = (c: ArrowColor) => (c === "Y" ? highlight : FIXED_ARROWS[c]);
    const myLetter = anySide ? game.turn() : orientation === "white" ? "w" : "b";
    const [selected, setSelected] = useState<string | null>(null);
    const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);

    // Every new position makes a wooden "tock" (a capture sounds fuller). Not on first render.
    const prevFen = useRef(fen);
    useEffect(() => {
        if (prevFen.current === fen) return;
        const captured = pieceCount(fen) < pieceCount(prevFen.current);
        prevFen.current = fen;
        play(captured ? "capture" : "move");
    }, [fen]);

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
        squareStyles[lastMove.from] = { backgroundColor: accent(28) };
        squareStyles[lastMove.to] = { backgroundColor: accent(40) };
    }
    for (const h of highlights) {
        squareStyles[h.square] = {
            boxShadow: `inset 0 0 0 4px ${h.color === "Y" ? accent(90) : FIXED_ARROWS[h.color]}`,
        };
    }
    if (flash) {
        squareStyles[flash.square] = {
            backgroundColor: flash.good
                ? "color-mix(in oklch, var(--success) 60%, transparent)"
                : "color-mix(in oklch, var(--destructive) 65%, transparent)",
        };
    }
    if (selected) squareStyles[selected] = { backgroundColor: accent(55) };
    // Legal-move hints: a dot for a quiet move, a ring for a capture. Drawn as elements in the
    // square (squareRenderer), not CSS gradients.
    const marks = new Map<string, "dot" | "ring">();
    for (const square of [...hints, ...targets]) {
        marks.set(square, game.get(square as never) ? "ring" : "dot");
    }

    return (
        <>
            <Chessboard
                options={{
                    position: fen,
                    pieces: PIECES,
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
                    squareRenderer: ({ square, children }) => {
                        const mark = marks.get(square);
                        return (
                            <div className="relative size-full">
                                {children}
                                {mark === "dot" && (
                                    <span className="pointer-events-none absolute left-1/2 top-1/2 size-[26%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--board-ink)]" />
                                )}
                                {mark === "ring" && (
                                    <span className="pointer-events-none absolute inset-[4%] rounded-full border-[0.35rem] border-[var(--board-ink)]" />
                                )}
                            </div>
                        );
                    },
                    lightSquareStyle: { backgroundColor: "var(--square-light)" },
                    darkSquareStyle: { backgroundColor: "var(--square-dark)" },
                    // Coordinates in the opposite square colour, so they suit every board.
                    lightSquareNotationStyle: { color: "var(--square-dark)" },
                    darkSquareNotationStyle: { color: "var(--square-light)" },
                    dropSquareStyle: { boxShadow: `inset 0 0 0 4px ${accent(80)}` },
                    boardStyle: { borderRadius: "4px", overflow: "hidden" },
                    animationDurationInMs: reducedMotion ? 0 : 180,
                    allowDrawingArrows: true,
                    arrows: arrows.map((a) => ({
                        startSquare: a.from,
                        endSquare: a.to,
                        color: arrowColor(a.color),
                    })),
                }}
            />
            <Dialog open={promotion !== null} onOpenChange={(open) => !open && setPromotion(null)}>
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle className="font-display text-2xl">Promote to</DialogTitle>
                        <DialogDescription>Choose the piece your pawn becomes.</DialogDescription>
                    </DialogHeader>
                    <div className="grid grid-cols-4 gap-2">
                        {PROMOTIONS.map(({ piece, label }) => (
                            <button
                                key={piece}
                                type="button"
                                className="flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg bg-square-light p-1.5 text-neutral-900 ring-1 ring-border transition hover:ring-2 hover:ring-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                onClick={() => {
                                    if (promotion) onMove(promotion.from, promotion.to, piece);
                                    setPromotion(null);
                                }}
                                aria-label={label}
                            >
                                <span className="min-h-0 w-full flex-1">
                                    <PieceImage
                                        piece={`${myLetter}${piece.toUpperCase()}` as PieceKey}
                                    />
                                </span>
                                <span className="text-[11px] font-medium">{label}</span>
                            </button>
                        ))}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}

function pieceCount(fen: string): number {
    return (fen.split(" ")[0]?.match(/[a-zA-Z]/g) ?? []).length;
}

// Pieces slide 180ms between positions, or jump with prefers-reduced-motion (followed live).
function useReducedMotion(): boolean {
    const [reduced, setReduced] = useState(false);
    useEffect(() => {
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        setReduced(mq.matches);
        const on = () => setReduced(mq.matches);
        mq.addEventListener("change", on);
        return () => mq.removeEventListener("change", on);
    }, []);
    return reduced;
}
