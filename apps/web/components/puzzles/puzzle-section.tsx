"use client";

// An opening page's "Puzzles" section: how far the learner is, and the way in. The page passes
// only the ids; the puzzles themselves are on /openings/<slug>/puzzles.
import Link from "next/link";
import type { Side } from "@chesshouse/openings";
import { Button } from "@/components/ui/button";
import { puzzleCounts, useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";

export function PuzzleSection({ slug, side, ids }: { slug: string; side: Side; ids: string[] }) {
    const progress = useProgress();
    const now = useNow();
    const counts = now ? puzzleCounts(progress, ids, now) : null;
    const left = counts ? counts.due + counts.total - counts.tried : ids.length;

    return (
        <section aria-labelledby="puzzles" className="mt-14">
            <h2 id="puzzles" className="font-display text-3xl">
                Puzzles
            </h2>
            <p className="mt-2 text-muted-foreground">
                Find the best move as {side === "white" ? "White" : "Black"} in positions from real
                games, easier ones first.
            </p>
            <p className="mt-3 flex min-h-6 flex-wrap gap-x-3 tabular-nums">
                {counts && (
                    <>
                        <span>
                            {counts.solved} of {counts.total} solved
                        </span>
                        {counts.due > 0 && (
                            <span className="font-medium text-primary">
                                {counts.due} to try again
                            </span>
                        )}
                    </>
                )}
            </p>
            <Button
                asChild
                size="sm"
                variant={left > 0 ? "default" : "secondary"}
                className="mt-4 max-sm:h-11"
            >
                <Link href={`/openings/${slug}/puzzles`}>
                    {!counts || counts.tried === 0
                        ? "Start puzzles"
                        : left > 0
                          ? "Continue puzzles"
                          : "Open puzzles"}
                </Link>
            </Button>
        </section>
    );
}
