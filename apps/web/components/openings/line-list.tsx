"use client";

import Link from "next/link";
import { lineKey } from "@chesshouse/openings/keys";
import type { Side } from "@chesshouse/openings";
import { Move, MoveLine } from "@/components/figurine";
import { Button } from "@/components/ui/button";
import { statusOf, useProgress } from "@/lib/progress";
import { statusLabel } from "@/lib/status";
import type { LineSummary } from "@/lib/summaries";
import { useNow } from "@/lib/use-now";

export function LineList({
    slug,
    side,
    lines,
}: {
    slug: string;
    side: Side;
    lines: LineSummary[];
}) {
    const progress = useProgress();
    const now = useNow();

    return (
        <ul className="card-group mt-3 divide-y divide-border">
            {lines.map((l) => {
                const p = progress.lines[lineKey(slug, l.id)];
                const status = now ? statusOf(p, now) : null;
                const learned = Boolean(p?.learnedAt);
                const trouble = Object.keys(p?.trouble?.spots ?? {}).length;
                return (
                    <li key={l.id} className="py-6 max-sm:px-4 max-sm:py-5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <h3 className="font-display text-2xl">{l.name}</h3>
                            <span className="flex flex-wrap items-baseline gap-x-3">
                                {status && (
                                    <span
                                        className={
                                            status.kind === "due"
                                                ? "text-sm font-medium text-primary"
                                                : "text-sm text-muted-foreground"
                                        }
                                    >
                                        {status.kind === "new"
                                            ? learned
                                                ? "Learned, not drilled yet"
                                                : "New"
                                            : statusLabel(status, now!)}
                                    </span>
                                )}
                                {trouble > 0 && (
                                    <span className="text-sm text-primary">
                                        {trouble === 1
                                            ? "1 trouble spot"
                                            : `${trouble} trouble spots`}
                                    </span>
                                )}
                            </span>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">{l.catalogName}</p>
                        {l.kind === "sideline" && <BranchLabel line={l} />}
                        <p className="mt-3 text-[0.95rem] leading-7">
                            <MoveLine sans={l.sans} />
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                            <Button asChild size="sm" variant={learned ? "secondary" : "default"}>
                                <Link href={`/openings/${slug}/${l.id}/learn`}>
                                    {learned ? "Walk through again" : "Learn this line"}
                                </Link>
                            </Button>
                            <Button asChild size="sm" variant={learned ? "default" : "ghost"}>
                                <Link href={`/openings/${slug}/${l.id}/drill`}>
                                    Drill it{side === "black" ? " as Black" : ""}
                                </Link>
                            </Button>
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}

// "Leaves the book at 2...d6": the move where a sideline leaves every main line. Plies are
// 1-based, so an odd ply is White's move.
function BranchLabel({ line }: { line: LineSummary }) {
    const san = line.sans[line.branchPly - 1];
    if (!san) return null;
    const number = Math.ceil(line.branchPly / 2);
    const dots = line.branchPly % 2 === 1 ? "." : "...";
    return (
        <p className="mt-0.5 text-sm text-muted-foreground">
            Leaves the book at {number}
            {dots}
            <Move san={san} />
        </p>
    );
}
