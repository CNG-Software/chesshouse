"use client";

import { useEffect, useRef } from "react";
import type { Side, Step } from "@chesshouse/openings";
import { Move } from "@/components/figurine";
import { cn } from "@/lib/utils";

// Moves in numbered pairs. `upTo` = how many plies are on the board; the learner's own moves
// are shown in the theme accent, moves still to come in faint text. Pass onJump to make moves
// clickable (learn mode).
export function MoveList({
    steps,
    upTo,
    side,
    onJump,
    hideFuture = false,
}: {
    steps: Step[];
    upTo: number;
    side: Side;
    onJump?: (ply: number) => void;
    hideFuture?: boolean;
}) {
    const list = useRef<HTMLOListElement>(null);
    const current = useRef<HTMLButtonElement>(null);
    // Keep the current move in view by scrolling the list only. scrollIntoView would also
    // scroll the page, and on phones the list sits below the board, so every move would drag
    // the page down past the board.
    useEffect(() => {
        const ol = list.current;
        const el = current.current;
        if (!ol || !el) return;
        const box = ol.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        if (r.top < box.top) ol.scrollTop += r.top - box.top;
        else if (r.bottom > box.bottom) ol.scrollTop += r.bottom - box.bottom;
    }, [upTo]);

    const rows: Step[][] = [];
    for (let i = 0; i < steps.length; i += 2) rows.push(steps.slice(i, i + 2));

    return (
        <ol
            ref={list}
            className="grid max-h-64 grid-cols-[2.5rem_1fr_1fr] gap-y-0.5 overflow-y-auto text-sm tabular-nums"
        >
            {rows.map((pair, r) => (
                <li key={r} className="contents">
                    <span className="py-1 pr-2 text-right text-muted-foreground">{r + 1}.</span>
                    {pair.map((s) => {
                        const played = s.ply <= upTo;
                        const isCurrent = s.ply === upTo;
                        if (hideFuture && !played) return <span key={s.ply} />;
                        return (
                            <button
                                key={s.ply}
                                ref={isCurrent ? current : undefined}
                                type="button"
                                disabled={!onJump}
                                onClick={() => onJump?.(s.ply)}
                                className={cn(
                                    "rounded px-2 py-1 text-left font-serif text-base transition-colors",
                                    !played
                                        ? "text-faint-foreground"
                                        : s.color === side
                                          ? "text-primary"
                                          : "text-foreground",
                                    isCurrent && "bg-secondary ring-1 ring-primary/60",
                                    onJump && !isCurrent && "hover:bg-muted",
                                )}
                            >
                                <Move san={s.san} />
                            </button>
                        );
                    })}
                </li>
            ))}
        </ol>
    );
}
