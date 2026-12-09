"use client";

import Link from "next/link";
import { lineKey } from "@chesshouse/openings/keys";
import type { Side } from "@chesshouse/openings";
import { MoveLine } from "@/components/figurine";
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
        <ul className="mt-3 divide-y divide-border/60">
            {lines.map((l) => {
                const p = progress.lines[lineKey(slug, l.id)];
                const status = now ? statusOf(p, now) : null;
                const learned = Boolean(p?.learnedAt);
                return (
                    <li key={l.id} className="py-6">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <h3 className="font-display text-2xl">{l.name}</h3>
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
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {l.eco}, {l.catalogName}
                        </p>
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
