"use client";

// One opening's puzzles (/openings/<slug>/puzzles): the due ones, then those never tried,
// easiest first (pickPuzzles). The list is fixed when the page opens, so solving one doesn't
// reshuffle what's left. While there is nothing to play it isn't fixed yet: synced progress may
// still arrive.
import { useState } from "react";
import Link from "next/link";
import type { Puzzle } from "@chesshouse/openings";
import { PuzzleHeading, PuzzleNotice, PuzzleRun, runTitle } from "@/components/puzzles/puzzle-run";
import { returning } from "@/components/puzzles/puzzle-text";
import { PuzzlePlaceholder } from "@/components/puzzles/puzzle-view";
import { Button } from "@/components/ui/button";
import { pickPuzzles, puzzleCounts, useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";

const TITLE = "Puzzles";

export function OpeningPuzzles({
    slug,
    name,
    puzzles,
}: {
    slug: string;
    name: string;
    puzzles: Puzzle[];
}) {
    const progress = useProgress();
    const now = useNow();
    const [run, setRun] = useState<{ n: number; items: Puzzle[] } | null>(null);
    const ids = puzzles.map((p) => p.id);

    if (now && !run) {
        const picked = pickPuzzles(progress, [{ slug, ids }], now, Infinity);
        const byId = new Map(puzzles.map((p) => [p.id, p]));
        const items = picked.flatMap((p) => byId.get(p.id) ?? []);
        if (items.length > 0) setRun({ n: 0, items });
    }
    if (!now) {
        return (
            <>
                <PuzzleHeading title={TITLE} />
                <PuzzlePlaceholder />
            </>
        );
    }

    const time = new Date();
    const { solved, total } = puzzleCounts(progress, ids, time);
    const allSolved = solved === total;
    const buttons = (
        <>
            <Button asChild className="max-sm:h-11">
                <Link href={`/openings/${slug}`}>Back to the {name}</Link>
            </Button>
            {(allSolved || !run) && (
                <Button
                    variant="ghost"
                    className="max-sm:h-11"
                    onClick={() => setRun({ n: (run?.n ?? 0) + 1, items: puzzles })}
                >
                    Play them all again
                </Button>
            )}
        </>
    );

    if (!run) {
        return (
            <>
                <PuzzleHeading title={TITLE} />
                <PuzzleNotice
                    title={allSolved ? `All ${total} solved` : "Nothing to play right now"}
                    lines={[
                        allSolved
                            ? `You've solved every puzzle from the ${name}.`
                            : `You've tried every puzzle from the ${name} and solved ${solved} of ${total}.`,
                        returning(progress, ids, time),
                    ]}
                >
                    {buttons}
                </PuzzleNotice>
            </>
        );
    }
    return (
        <PuzzleRun
            key={run.n}
            title={TITLE}
            restarted={run.n > 0}
            items={run.items.map((puzzle) => ({ puzzle, openingName: name }))}
            finish={(clean) => (
                <PuzzleNotice
                    focus
                    title={runTitle(clean, run.items.length)}
                    lines={[
                        allSolved ? `You've solved every puzzle from the ${name}.` : null,
                        returning(progress, ids, time),
                    ]}
                >
                    {buttons}
                </PuzzleNotice>
            )}
        />
    );
}
