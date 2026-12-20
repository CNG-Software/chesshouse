"use client";

// Drill the learner's starred openings as a game would: each round the opponent picks one of
// the lines (due and shaky lines more often), and the learner has to recognise it. The line is
// named only at the end, then graded like any drill (lib/repertoire-drill.ts). The starred
// openings' lessons are fetched in the browser (lib/opening-lines.ts).
import { useState } from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import { DrillView } from "@/components/lesson/drill-view";
import { Button } from "@/components/ui/button";
import { useOpeningLines } from "@/lib/opening-lines";
import { readProgress, repertoireSlugs, useProgress } from "@/lib/progress";
import { pickLine, type DrillTarget } from "@/lib/repertoire-drill";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export function RepertoireDrill() {
    const progress = useProgress();
    const now = useNow();
    const [round, setRound] = useState<{ n: number; key: string } | null>(null);
    const slugs = repertoireSlugs(progress);
    const loaded = useOpeningLines(now ? slugs : null);

    if (!now) return <Heading />;
    if (slugs.length > 0 && !loaded.lines) {
        return (
            <>
                <Heading compact />
                <p className="text-muted-foreground" aria-live="polite">
                    {loaded.failed
                        ? "Couldn't load the lessons. Check your connection and reload the page."
                        : "Loading your repertoire…"}
                </p>
            </>
        );
    }

    const starred = new Set(slugs);
    const cands = (loaded.lines ?? []).filter((l) => starred.has(l.slug));

    function nextRound(avoid?: string) {
        const pick = pickLine(cands, readProgress(), new Date(), Math.random, avoid);
        setRound((r) => (pick ? { n: (r?.n ?? 0) + 1, key: pick.key } : null));
    }

    if (cands.length === 0) {
        return (
            <>
                <Heading />
                <section className="mt-8 max-w-xl border-l-2 border-primary pl-6">
                    <Star className="size-8 text-primary" aria-hidden />
                    <h2 className="mt-3 font-display text-4xl">No openings starred yet</h2>
                    <p className="mt-2 leading-relaxed text-muted-foreground">
                        Star the openings you play. This drill mixes their lines and lets your
                        opponent&apos;s moves decide which one you get.
                    </p>
                    <Button asChild className="mt-6">
                        <Link href="/openings">Browse openings</Link>
                    </Button>
                </section>
            </>
        );
    }

    const current = round ? cands.find((c) => c.key === round.key) : undefined;
    if (!round || !current) {
        nextRound();
        return <Heading compact />;
    }

    const alternatives: DrillTarget[] = cands
        .filter((c) => c.side === current.side)
        .map(({ key, slug, openingName, line }) => ({ key, slug, openingName, line }));

    return (
        <>
            <Heading
                compact
                subtitle={`Round ${round.n}, as ${current.side === "white" ? "White" : "Black"}`}
            />
            <DrillView
                key={round.n}
                slug={current.slug}
                side={current.side}
                line={current.line}
                openingName={current.openingName}
                alternatives={alternatives}
                next={{ label: "Next round", onClick: () => nextRound(current.key) }}
            />
        </>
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
                Drill my repertoire
            </h1>
            <p
                className={cn(
                    "text-muted-foreground",
                    compact ? "mt-0.5 text-sm sm:mt-2 sm:text-base" : "mt-2",
                )}
            >
                {subtitle ?? "Your opponent picks one of your lines. Recognise it and answer."}
            </p>
        </div>
    );
}
