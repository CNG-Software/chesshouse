"use client";

// The daily review: every line whose spaced-repetition date has arrived, most overdue first,
// drilled one after another. The queue is fixed when the page opens, so finishing a line
// (which reschedules it) doesn't reshuffle what's left. The page ships only line names; the
// lessons for the queue are fetched once it's known (lib/opening-lines.ts).
//
// Once no line is due, the page shows what's coming, the puzzles (missed ones that are back, and
// a mix; components/puzzles/review-puzzles.tsx) and the trouble spots.
import { useState } from "react";
import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { Move } from "@/components/figurine";
import { DrillView } from "@/components/lesson/drill-view";
import { dueIn, ReviewPuzzlesSection } from "@/components/puzzles/review-puzzles";
import { Button } from "@/components/ui/button";
import {
    dueKeys,
    repertoireSlugs,
    statusOf,
    troubleSpots,
    useProgress,
    type ProgressState,
    type PuzzleSet,
} from "@/lib/progress";
import { useOpeningLines } from "@/lib/opening-lines";
import { inTime } from "@/lib/status";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

// Line key -> the names shown in lists, for every lesson line.
export type LineNames = Record<string, { openingName: string; lineName: string }>;

export function ReviewView({ names, puzzles }: { names: LineNames; puzzles: PuzzleSet[] }) {
    const progress = useProgress();
    const now = useNow();
    const [queue, setQueue] = useState<string[] | null>(null);
    const [index, setIndex] = useState(0);

    // Freeze the queue the first time we know the time.
    const q = queue ?? (now ? dueKeys(progress, now).filter((k) => k in names) : []);
    if (now && queue === null && q.length > 0) setQueue(q);
    const loaded = useOpeningLines(queue ? queue.map((k) => k.split("/")[0]!) : null);

    if (!now) return <Heading />;

    if (q[index] && !loaded.lines) {
        return (
            <>
                <Heading compact subtitle={`Line ${index + 1} of ${q.length}`} />
                <p className="text-muted-foreground" aria-live="polite">
                    {loaded.failed
                        ? "Couldn't load the lessons. Check your connection and reload the page."
                        : "Loading your lines…"}
                </p>
            </>
        );
    }
    const current = q[index] ? loaded.lines?.find((l) => l.key === q[index]) : undefined;
    if (current) {
        const last = index === q.length - 1;
        return (
            <>
                <Heading
                    compact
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
    const starred = repertoireSlugs(progress).length > 0;
    const puzzlesDue = dueIn(progress, puzzles, now).length;
    const puzzleSection = <ReviewPuzzlesSection sets={puzzles} now={now} />;
    // Due puzzles lead the page, unless the lines were only just finished.
    const puzzlesFirst = puzzlesDue > 0 && !finished;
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
            {puzzlesFirst && puzzleSection}
            <section
                className={cn(
                    "max-w-xl border-l-2 border-primary pl-6",
                    puzzlesFirst ? "mt-12" : "mt-8",
                )}
            >
                <CalendarCheck className="size-8 text-primary" aria-hidden />
                <h2 className="mt-3 font-display text-4xl">
                    {puzzlesDue === 0
                        ? finished
                            ? "Review done"
                            : "Nothing due right now"
                        : finished
                          ? "Lines done"
                          : "No lines due"}
                </h2>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                    {finished
                        ? `Nice work. Each line is rescheduled based on how well you knew it.${
                              puzzlesDue > 0 ? " Next, the puzzles you missed." : ""
                          }`
                        : Object.keys(progress.lines).length === 0
                          ? "Learn a line and drill it once. It will come back here when it's time to review."
                          : "Lines come back here when they're due. Learn something new in the meantime."}
                </p>
                {upcoming.length > 0 && (
                    <ul className="mt-5 grid gap-1.5 text-sm">
                        {upcoming.map(({ key, status }) => {
                            const l = names[key];
                            if (!l) return null;
                            return (
                                <li key={key} className="flex justify-between gap-4">
                                    <span>
                                        {l.openingName}: {l.lineName}
                                    </span>
                                    <span className="tabular-nums text-muted-foreground">
                                        {inTime(status.due, now)}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <div className="mt-6 flex flex-wrap gap-2">
                    {starred && (
                        <Button asChild variant={puzzlesDue > 0 ? "secondary" : "default"}>
                            <Link href="/review/repertoire">Drill my repertoire</Link>
                        </Button>
                    )}
                    <Button
                        asChild
                        variant={starred ? "ghost" : puzzlesDue > 0 ? "secondary" : "default"}
                    >
                        <Link href="/openings">Browse openings</Link>
                    </Button>
                </div>
            </section>
            {!puzzlesFirst && puzzleSection}
            <TroubleSpots progress={progress} names={names} />
        </>
    );
}

// The moves the learner keeps missing, each with a short practice drill that starts a few moves
// before it. Hidden when there are none. Progress is empty on the server and the first render,
// so this only ever appears after mount. The list needs no lesson data: each spot stores its SAN.
function TroubleSpots({ progress, names }: { progress: ProgressState; names: LineNames }) {
    const spots = troubleSpots(progress)
        .filter((s) => s.key in names)
        .slice(0, 8);
    if (spots.length === 0) return null;
    return (
        <section className="mt-12 max-w-xl">
            <h2 className="font-display text-3xl">Trouble spots</h2>
            <p className="mt-2 leading-relaxed text-muted-foreground">
                Moves you've missed. Practise each from a few moves earlier; two clean runs clear
                it.
            </p>
            <ul className="card-group mt-4 divide-y divide-border border-y border-border">
                {spots.map(({ key, ply, mark }) => {
                    const l = names[key]!;
                    // ply indexes line.steps, which start at White's first move.
                    const number = `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? "." : "..."}`;
                    const label = `${number}${mark.san}, ${l.openingName}: ${l.lineName}`;
                    return (
                        <li
                            key={`${key}:${ply}`}
                            className="flex items-center gap-4 py-3 max-sm:px-4"
                        >
                            <div className="min-w-0 flex-1">
                                <p className="font-serif text-lg leading-snug">
                                    <span className="whitespace-nowrap">
                                        {number}
                                        <Move san={mark.san} />
                                    </span>{" "}
                                    <span className="text-muted-foreground">
                                        missed {mark.misses === 1 ? "once" : `${mark.misses} times`}
                                    </span>
                                </p>
                                <p className="mt-0.5 text-sm text-muted-foreground">
                                    {l.openingName}: {l.lineName}
                                </p>
                            </div>
                            {/* key is lineKey(slug, lineId) = "<slug>/<lineId>", so it is
                                the line's path segment as it stands. */}
                            <Button asChild size="sm" variant="secondary" className="shrink-0">
                                <Link
                                    href={`/openings/${key}/drill?from=${ply}`}
                                    aria-label={`Practise ${label}`}
                                >
                                    Practise
                                </Link>
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

// `compact` while a line is drilled, so the board and its feedback fit on a phone screen.
function Heading({ subtitle, compact = false }: { subtitle?: string; compact?: boolean }) {
    return (
        <div className={compact ? "mb-3 sm:mb-6" : "mb-6"}>
            <h1
                className={cn(
                    "font-display sm:text-6xl",
                    compact ? "text-2xl leading-tight sm:leading-none" : "text-5xl",
                )}
            >
                Review
            </h1>
            <p
                className={cn(
                    "text-muted-foreground",
                    compact ? "mt-0.5 text-sm sm:mt-2 sm:text-base" : "mt-2",
                )}
            >
                {subtitle ?? "The lines and puzzles you are due to go over again."}
            </p>
        </div>
    );
}
