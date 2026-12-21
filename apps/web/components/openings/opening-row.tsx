"use client";

// One opening in a shelf: its key position, name, one-line summary and how far along the
// learner is. The row is the link; the star (a sibling, since a button can't sit inside a
// link) adds the opening to the learner's repertoire.
import Link from "next/link";
import { MiniBoard } from "@/components/board/mini-board";
import { MoveLine } from "@/components/figurine";
import { StarButton } from "@/components/openings/star-button";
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
        <div className="relative">
            <Link
                href={`/openings/${opening.slug}`}
                className="group grid grid-cols-[5.5rem_1fr] items-center gap-x-5 gap-y-1 rounded-lg py-4 pl-3 pr-12 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring press max-sm:gap-x-4 max-sm:rounded-none max-sm:pl-4 max-sm:pr-14 max-sm:focus-visible:ring-inset max-sm:active:bg-muted sm:grid-cols-[6.5rem_1fr_auto]"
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
                <div className="col-start-2 flex items-center gap-3 text-sm text-muted-foreground max-sm:flex-col max-sm:items-start max-sm:gap-0.5 sm:col-start-3 sm:flex-col sm:items-end sm:gap-1">
                    <span>{lineCount(opening)}</span>
                    <span className={p && p.due > 0 ? "text-primary" : undefined}>
                        {!p || p.drilled === 0
                            ? "Not started"
                            : p.due > 0
                              ? `${p.due} due`
                              : `${p.drilled} of ${p.total} drilled`}
                    </span>
                </div>
            </Link>
            <StarButton
                slug={opening.slug}
                name={opening.name}
                className="absolute right-2 top-3 max-sm:right-1.5 max-sm:top-2 max-sm:size-11 sm:top-1/2 sm:-translate-y-1/2"
            />
        </div>
    );
}

// "3 lines, 2 sidelines, beginner"; the sideline count only when there are some.
function lineCount(o: OpeningSummary): string {
    const sides = o.lines.filter((l) => l.kind === "sideline").length;
    const mains = o.lines.length - sides;
    return [
        mains === 1 ? "1 line" : `${mains} lines`,
        sides === 0 ? null : sides === 1 ? "1 sideline" : `${sides} sidelines`,
        o.level,
    ]
        .filter(Boolean)
        .join(", ");
}
