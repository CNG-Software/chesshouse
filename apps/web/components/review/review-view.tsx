"use client";

// The daily review: every line whose spaced-repetition date has arrived, most overdue first,
// drilled one after another. The queue is fixed when the page opens, so finishing a line
// (which reschedules it) doesn't reshuffle what's left.
import { useState } from "react";
import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import type { Line, Side } from "@chesshouse/openings";
import { DrillView } from "@/components/lesson/drill-view";
import { Button } from "@/components/ui/button";
import { dueKeys, statusOf, useProgress } from "@/lib/progress";
import { inTime } from "@/lib/status";
import { useNow } from "@/lib/use-now";

export type ReviewLine = { key: string; slug: string; side: Side; openingName: string; line: Line };

export function ReviewView({ lines }: { lines: ReviewLine[] }) {
    const progress = useProgress();
    const now = useNow();
    const [queue, setQueue] = useState<string[] | null>(null);
    const [index, setIndex] = useState(0);

    if (!now) return <Heading />;

    const byKey = new Map(lines.map((l) => [l.key, l]));
    // Freeze the queue the first time we know the time.
    const q = queue ?? dueKeys(progress, now).filter((k) => byKey.has(k));
    if (queue === null && q.length > 0) setQueue(q);

    const current = q[index] ? byKey.get(q[index]!) : undefined;
    if (current) {
        const last = index === q.length - 1;
        return (
            <>
                <Heading
                    subtitle={`Line ${index + 1} of ${q.length}, from the ${current.openingName}`}
                />
                <DrillView
                    key={current.key}
                    slug={current.slug}
                    side={current.side}
                    line={current.line}
                    openingName={current.openingName}
                    next={{
                        label: last ? "Finish review" : "Next line",
                        onClick: () => setIndex((i) => i + 1),
                    }}
                />
            </>
        );
    }

    const finished = queue !== null;
    const upcoming = Object.entries(progress.lines)
        .map(([key, p]) => ({ key, status: statusOf(p, now) }))
        .filter(
            (
                x,
            ): x is {
                key: string;
                status: { kind: "scheduled"; due: Date; state: "learning" | "review" };
            } => x.status.kind === "scheduled",
        )
        .sort((a, b) => a.status.due.getTime() - b.status.due.getTime())
        .slice(0, 5);

    return (
        <>
            <Heading />
            <section className="mt-8 max-w-xl border-l-2 border-primary pl-6">
                <CalendarCheck className="size-8 text-primary" aria-hidden />
                <h2 className="mt-3 font-display text-4xl">
                    {finished ? "Review done" : "Nothing due right now"}
                </h2>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                    {finished
                        ? "Nice work. Each line is rescheduled based on how well you knew it."
                        : Object.keys(progress.lines).length === 0
                          ? "Learn a line and drill it once. It will come back here when it's time to review."
                          : "Lines come back here when they're due. Learn something new in the meantime."}
                </p>
                {upcoming.length > 0 && (
                    <ul className="mt-5 grid gap-1.5 text-sm">
                        {upcoming.map(({ key, status }) => {
                            const l = byKey.get(key);
                            if (!l) return null;
                            return (
                                <li key={key} className="flex justify-between gap-4">
                                    <span>
                                        {l.openingName}: {l.line.name}
                                    </span>
                                    <span className="tabular-nums text-muted-foreground">
                                        {inTime(status.due, now)}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <Button asChild className="mt-6">
                    <Link href="/openings">Browse openings</Link>
                </Button>
            </section>
        </>
    );
}

function Heading({ subtitle }: { subtitle?: string }) {
    return (
        <div className="mb-6">
            <h1 className="font-display text-5xl sm:text-6xl">Review</h1>
            <p className="mt-2 text-muted-foreground">
                {subtitle ?? "The lines you are due to review, most overdue first."}
            </p>
        </div>
    );
}
