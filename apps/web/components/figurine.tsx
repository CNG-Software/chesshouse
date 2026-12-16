"use client";

// Figurine notation, as chess books print moves: ♘f3 instead of Nf3. The piece is drawn
// from the Classic set (react-chessboard's defaultPieces) whatever set the board uses, since
// figurines are typography; it looks the same on every system, with no symbol font to load. The piece is drawn as a solid
// silhouette in the text colour, like book figurines. Screen readers get plain SAN.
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
                className="mr-[0.04em] inline-block size-[1.1em] align-[-0.18em] [&_path]:fill-current [&_path]:stroke-current [&_path]:[stroke-width:0.6]"
            >
                {draw?.()}
            </span>
            <span aria-hidden>{san.slice(1)}</span>
        </span>
    );
}

// "1. e4 e5 2. ♘f3 ♘c6" as inline elements.
export function MoveLine({ sans, className }: { sans: string[]; className?: string }) {
    return (
        <span className={className}>
            {sans.map((san, i) => (
                <span key={i}>
                    {i % 2 === 0 && <span className="text-muted-foreground">{i / 2 + 1}. </span>}
                    <Move san={san} />
                    {i < sans.length - 1 ? " " : ""}
                </span>
            ))}
        </span>
    );
}
