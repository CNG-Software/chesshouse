"use client";

// The game viewer's move list: numbered pairs, every move clickable. The learner's moves that
// still followed the line are in the accent; the move that left it is underlined; a move judged
// an inaccuracy, mistake or blunder carries "?!", "?" or "??" (the opponent's quieter), with the
// word for screen readers. Only the list scrolls to keep the current move in view
// (scrollIntoView would drag the page on phones; see move-list.tsx).
import { useEffect, useRef } from "react";
import { Move } from "@/components/figurine";
import { GLYPH, playedBy, VERDICT_WORD, type Judgement } from "@/components/games/judgements";
import type { Color } from "@/lib/game-insights";
import type { ReplayPly } from "@/lib/game-replay";
import { cn } from "@/lib/utils";

export function GameMoves({
    plies,
    pos,
    side,
    inBook,
    exit,
    leftBy,
    judgements,
    onJump,
}: {
    plies: ReplayPly[];
    pos: number;
    side: Color;
    inBook: number;
    exit: number | null;
    leftBy: "you" | "opponent" | null;
    judgements: (Judgement | null)[];
    onJump: (pos: number) => void;
}) {
    const list = useRef<HTMLOListElement>(null);
    const current = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const ol = list.current;
        const el = current.current;
        if (!ol) return;
        if (!el) {
            ol.scrollTop = 0; // the starting position
            return;
        }
        const box = ol.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        if (r.top < box.top) ol.scrollTop += r.top - box.top;
        else if (r.bottom > box.bottom) ol.scrollTop += r.bottom - box.bottom;
    }, [pos]);

    const rows: number[][] = [];
    for (let i = 0; i < plies.length; i += 2) rows.push(i + 1 < plies.length ? [i, i + 1] : [i]);

    return (
        <ol
            ref={list}
            aria-label="Moves"
            className="grid max-h-80 grid-cols-[2.5rem_1fr_1fr] gap-y-0.5 overflow-y-auto p-px text-sm tabular-nums lg:max-h-50"
        >
            {rows.map((pair, r) => (
                <li key={r} className="contents">
                    <span className="self-center pr-2 text-right text-muted-foreground">
                        {r + 1}.
                    </span>
                    {pair.map((i) => {
                        const p = plies[i]!;
                        const mine = playedBy(i, side);
                        const isCurrent = i + 1 === pos;
                        const isExit = i === exit;
                        const j = judgements[i];
                        const glyph = j ? GLYPH[j.verdict] : undefined;
                        const label = [
                            p.san,
                            glyph && j ? VERDICT_WORD[j.verdict].toLowerCase() : null,
                            isExit
                                ? leftBy === "you"
                                    ? "you left the line"
                                    : "your opponent left the book"
                                : null,
                        ].filter(Boolean);
                        return (
                            <button
                                key={i}
                                ref={isCurrent ? current : undefined}
                                type="button"
                                onClick={() => onJump(i + 1)}
                                aria-current={isCurrent ? "step" : undefined}
                                aria-label={label.length > 1 ? label.join(", ") : undefined}
                                className={cn(
                                    "min-h-11 rounded px-2 py-1 text-left font-serif text-base transition-colors motion-reduce:transition-none sm:min-h-0",
                                    i < inBook && mine ? "text-primary" : "text-foreground",
                                    isExit &&
                                        "underline decoration-2 underline-offset-4 " +
                                            (leftBy === "you"
                                                ? "decoration-destructive"
                                                : "decoration-faint-foreground"),
                                    isCurrent
                                        ? "bg-secondary ring-1 ring-primary/60"
                                        : "hover:bg-muted",
                                )}
                            >
                                <Move san={p.san} />
                                {glyph && (
                                    <span
                                        aria-hidden
                                        className={cn(
                                            "ml-0.5 font-sans text-sm",
                                            !mine
                                                ? "text-faint-foreground"
                                                : j?.verdict === "inaccuracy"
                                                  ? "text-muted-foreground"
                                                  : "text-destructive",
                                        )}
                                    >
                                        {glyph}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </li>
            ))}
        </ol>
    );
}
