"use client";

// The daily review: every line whose spaced-repetition date has arrived, most overdue first,
// drilled one after another. The queue is fixed when the page opens, so finishing a line
// (which reschedules it) doesn't reshuffle what's left. The page ships only line names; the
// lessons for the queue are fetched once it's known (lib/opening-lines.ts).
import { useState } from "react";
import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { Move } from "@/components/figurine";
import { DrillView } from "@/components/lesson/drill-view";
import { Button } from "@/components/ui/button";
import {
    dueKeys,
    repertoireSlugs,
    statusOf,
    troubleSpots,
    useProgress,
    type ProgressState,
} from "@/lib/progress";
import { useOpeningLines } from "@/lib/opening-lines";
import { inTime } from "@/lib/status";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

// Line key -> the names shown in lists, for every lesson line.
export type LineNames = Record<string, { openingName: string; lineName: string }>;

export function ReviewView({ names }: { names: LineNames }) {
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
                    {repertoireSlugs(progress).length > 0 && (
                        <Button asChild>
                            <Link href="/review/repertoire">Drill my repertoire</Link>
                        </Button>
                    )}
                    <Button
                        asChild
                        variant={repertoireSlugs(progress).length > 0 ? "ghost" : "default"}
                    >
                        <Link href="/openings">Browse openings</Link>
                    </Button>
                </div>
            </section>
            <TroubleSpots progress={progress} names={names} />
            {/* lib/chesscom.ts CHESSCOM_GAMES, written out so that importing it doesn't
                bring the Chess.com code into this page, and the card is dropped when off. */}
            {process.env.NEXT_PUBLIC_CHESSCOM_GAMES === "1" && <YourGamesCard />}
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

// The way into "Your games" (/review/games), when the feature is switched on.
function YourGamesCard() {
    return (
        <section className="mt-12 max-w-xl rounded-lg border border-border bg-card p-5 max-sm:rounded-2xl">
            <h2 className="font-display text-3xl">Your games</h2>
            <p className="mt-2 leading-relaxed text-muted-foreground">
                See where your Chess.com games leave the lines you&apos;ve learned, and practise
                those moves.
            </p>
            <Button asChild variant="secondary" className="mt-4 max-sm:h-11">
                <Link href="/review/games">Open your games</Link>
            </Button>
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
                {subtitle ?? "The lines you are due to review, most overdue first."}
            </p>
        </div>
    );
}
