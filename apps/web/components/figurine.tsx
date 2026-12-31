"use client";

// Figurine notation, as chess books print moves: ♘f3 instead of Nf3. The piece is drawn
// from the Classic set (react-chessboard's defaultPieces) whatever set the board uses, since
// figurines are typography; it looks the same on every system, with no symbol font to load.
// The piece is a solid silhouette in the text colour, like book figurines. Screen readers get
// plain SAN. The set's SVGs carry inline fill/stroke styles (white bodies, black outlines, the
// knight's black eye) and the queen's crown balls are <circle>s, so every descendant is forced
// to currentColor with !important; the inner detail lines vanish into the silhouette. Stroke
// width 1 (of 45) keeps the king's cross legible at text size without bloating the shape.
import { defaultPieces } from "react-chessboard";
import { cn } from "@/lib/utils";

const PIECE = /^([KQRBN])/;

export function Move({ san, className }: { san: string; className?: string }) {
    const m = PIECE.exec(san);
    if (!m) {
        return <span className={cn("whitespace-nowrap", className)}>{san}</span>;
    }
    const draw = defaultPieces[`w${m[1]}`];
    return (
        <span className={cn("whitespace-nowrap", className)} aria-label={san}>
            <span
                aria-hidden
                className="mr-[0.04em] inline-block size-[1.1em] align-[-0.18em] [&_*]:fill-current! [&_*]:stroke-current! [&_*]:[stroke-width:1]"
            >
                {draw?.({ fill: "currentColor" })}
            </span>
            <span aria-hidden>{san.slice(1)}</span>
        </span>
    );
}

// "1. e4 e5 2. ♘f3 ♘c6" as inline elements. A line can start later: `from` is the first move's
// number, and `blackFirst` says Black plays it ("1... ♘f6 2. ♘f3"). With `onStep` every move is a
// button for the position after it (`at`: how many moves are on the board; those ahead are faint).
export function MoveLine({
    sans,
    from = 1,
    blackFirst = false,
    at = sans.length,
    onStep,
    className,
}: {
    sans: string[];
    from?: number;
    blackFirst?: boolean;
    at?: number;
    onStep?: (at: number) => void;
    className?: string;
}) {
    return (
        <span className={className}>
            {sans.map((san, i) => {
                const half = blackFirst ? i + 1 : i; // half-moves since White's move `from`
                const number = from + Math.floor(half / 2);
                return (
                    <span key={i}>
                        {half % 2 === 0 ? (
                            <span className="text-muted-foreground">{number}. </span>
                        ) : (
                            i === 0 && <span className="text-muted-foreground">{number}... </span>
                        )}
                        {onStep ? (
                            <button
                                type="button"
                                onClick={() => onStep(i + 1)}
                                aria-current={i + 1 === at ? "step" : undefined}
                                className={cn(
                                    "min-w-8 rounded px-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none max-sm:min-h-11 max-sm:min-w-11",
                                    i < at ? "text-foreground" : "text-faint-foreground",
                                    i + 1 === at
                                        ? "bg-secondary ring-1 ring-primary/60"
                                        : "hover:bg-muted",
                                )}
                            >
                                <Move san={san} />
                            </button>
                        ) : (
                            <Move san={san} />
                        )}
                        {i < sans.length - 1 ? " " : ""}
                    </span>
                );
            })}
        </span>
    );
}
