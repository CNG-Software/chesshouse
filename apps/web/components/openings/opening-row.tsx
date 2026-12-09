"use client";

// One opening in a shelf: its key position, name, one-line summary and how far along the
// learner is. The whole row is the link.
import Link from "next/link";
import { MiniBoard } from "@/components/board/mini-board";
import { MoveLine } from "@/components/figurine";
import { useProgress } from "@/lib/progress";
import { openingProgress } from "@/lib/status";
import type { OpeningSummary } from "@/lib/summaries";
import { useNow } from "@/lib/use-now";

export function OpeningRow({ opening }: { opening: OpeningSummary }) {
    const progress = useProgress();
    const now = useNow();
    const p = now ? openingProgress(opening, progress, now) : null;
    const firstSentence = opening.summary.split(/(?<=\.)\s/)[0];

    return (
        <Link
            href={`/openings/${opening.slug}`}
            className="group grid grid-cols-[5.5rem_1fr] items-center gap-x-5 gap-y-1 rounded-lg px-3 py-4 transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[6.5rem_1fr_auto]"
        >
            <MiniBoard
                fen={opening.key.fen}
                orientation={opening.side}
                arrow={opening.key.arrow}
                label={`${opening.name}, key position`}
                className="row-span-2 w-full ring-1 ring-border sm:row-span-1"
            />
            <div className="min-w-0">
                <h3 className="font-display text-2xl leading-tight group-hover:text-primary">
                    {opening.name}
                </h3>
                <p className="mt-0.5 text-sm text-muted-foreground">
                    <MoveLine sans={opening.key.sans} />
                </p>
                <p className="mt-2 hidden max-w-[60ch] text-[0.95rem] leading-relaxed text-foreground/85 sm:block">
                    {firstSentence}
                </p>
            </div>
            <div className="col-start-2 flex items-center gap-3 text-sm text-muted-foreground sm:col-start-3 sm:flex-col sm:items-end sm:gap-1">
                <span>
                    {opening.lines.length} lines, {opening.level}
                </span>
                <span className={p && p.due > 0 ? "text-primary" : undefined}>
                    {!p || p.drilled === 0
                        ? "Not started"
                        : p.due > 0
                          ? `${p.due} due`
                          : `${p.drilled} of ${p.total} drilled`}
                </span>
            </div>
        </Link>
    );
}
