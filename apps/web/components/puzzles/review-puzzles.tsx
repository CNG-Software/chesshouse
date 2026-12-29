"use client";

// Review's puzzles: the section on /review (ReviewPuzzlesSection) and the page that plays them,
// /review/puzzles (ReviewPuzzles): ten from the starred openings, or with ?due=1 every missed
// one that's back, from any opening. The pages ship only ids; once the list is fixed, the
// puzzles are fetched (lib/opening-puzzles.ts).
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PuzzleHeading, PuzzleNotice, PuzzleRun, runTitle } from "@/components/puzzles/puzzle-run";
import { returning } from "@/components/puzzles/puzzle-text";
import { PuzzlePlaceholder } from "@/components/puzzles/puzzle-view";
import { Button } from "@/components/ui/button";
import { useOpeningPuzzles } from "@/lib/opening-puzzles";
import {
    duePuzzles,
    inRepertoire,
    pickPuzzles,
    PUZZLE_MIX,
    useProgress,
    type ProgressState,
    type PuzzleRef,
    type PuzzleSet,
} from "@/lib/progress";
import { useNow } from "@/lib/use-now";

// The due puzzles that still exist (a refreshed set could drop one).
export function dueIn(state: ProgressState, sets: PuzzleSet[], now: Date): PuzzleRef[] {
    const slugOf = new Map(sets.flatMap((s) => s.ids.map((id) => [id, s.slug])));
    return duePuzzles(state, now).flatMap(({ id }) => {
        const slug = slugOf.get(id);
        return slug ? { id, slug } : [];
    });
}

const starredSets = (state: ProgressState, sets: PuzzleSet[]) =>
    sets.filter((s) => inRepertoire(state, s.slug));

export function ReviewPuzzlesSection({ sets, now }: { sets: PuzzleSet[]; now: Date }) {
    const progress = useProgress();
    if (sets.length === 0) return null;
    const due = dueIn(progress, sets, now).length;
    const starred = starredSets(progress, sets);
    const mix = pickPuzzles(progress, starred, now, PUZZLE_MIX).length;

    return (
        <section className="mt-12 max-w-xl" aria-labelledby="review-puzzles">
            <h2 id="review-puzzles" className="font-display text-3xl">
                Puzzles
            </h2>
            {due > 0 && (
                <p className="mt-2 font-serif text-xl">
                    {due} {due === 1 ? "puzzle" : "puzzles"} to try again
                </p>
            )}
            <p className="mt-2 leading-relaxed text-muted-foreground">
                {starred.length === 0
                    ? "Star an opening you play, and its puzzles are mixed here."
                    : mix === 0
                      ? "You've tried every puzzle from your starred openings."
                      : `Mixed puzzles come from your starred openings, ${PUZZLE_MIX} at a time.`}
            </p>
            <div className="mt-4 flex flex-wrap gap-2 empty:hidden">
                {due > 0 && (
                    <Button asChild className="max-sm:h-11">
                        <Link href="/review/puzzles?due=1">
                            Try {due === 1 ? "it" : "them"} again
                        </Link>
                    </Button>
                )}
                {mix > 0 && (
                    <Button asChild variant="secondary" className="max-sm:h-11">
                        <Link href="/review/puzzles">Mixed puzzles</Link>
                    </Button>
                )}
            </div>
        </section>
    );
}

export function ReviewPuzzles({ sets }: { sets: PuzzleSet[] }) {
    // useSearchParams needs a boundary: the static page holds the fallback.
    return (
        <Suspense fallback={<Waiting title="Puzzles" />}>
            <FromAddress sets={sets} />
        </Suspense>
    );
}

function FromAddress({ sets }: { sets: PuzzleSet[] }) {
    const due = useSearchParams().get("due") === "1";
    const [round, setRound] = useState(0);
    return (
        <Session
            key={`${due ? "due" : "mix"}:${round}`}
            sets={sets}
            due={due}
            restarted={round > 0}
            onMore={() => setRound((r) => r + 1)}
        />
    );
}

function Session({
    sets,
    due,
    restarted,
    onMore,
}: {
    sets: PuzzleSet[];
    due: boolean;
    restarted: boolean;
    onMore: () => void;
}) {
    const progress = useProgress();
    const now = useNow();
    const [queue, setQueue] = useState<PuzzleRef[] | null>(null);
    const title = due ? "Puzzles to try again" : "Mixed puzzles";
    const starred = starredSets(progress, sets);

    // Freeze the list once there is one. An empty one stays open: synced stars and due puzzles
    // may still arrive.
    if (now && !queue) {
        const picked = due
            ? dueIn(progress, sets, now)
            : pickPuzzles(progress, starred, now, PUZZLE_MIX);
        if (picked.length > 0) setQueue(picked);
    }
    const loaded = useOpeningPuzzles(queue ? queue.map((p) => p.slug) : null);

    if (!now) return <Waiting title={title} />;

    const back = (
        <Button asChild className="max-sm:h-11">
            <Link href="/review">Back to Review</Link>
        </Button>
    );
    if (!queue) {
        const noStars = !due && starred.length === 0;
        return (
            <>
                <PuzzleHeading title={title} />
                <PuzzleNotice
                    title={noStars ? "No openings starred yet" : "Nothing to play right now"}
                    lines={[
                        due
                            ? "Puzzles you miss come back here the next day."
                            : noStars
                              ? "Star an opening you play, and its puzzles are mixed here."
                              : "You've tried every puzzle from your starred openings.",
                        noStars
                            ? null
                            : returning(
                                  progress,
                                  (due ? sets : starred).flatMap((s) => s.ids),
                                  now,
                              ),
                    ]}
                >
                    {noStars && (
                        <Button asChild className="max-sm:h-11">
                            <Link href="/openings">Browse openings</Link>
                        </Button>
                    )}
                    {noStars ? (
                        <Button asChild variant="ghost" className="max-sm:h-11">
                            <Link href="/review">Back to Review</Link>
                        </Button>
                    ) : (
                        back
                    )}
                </PuzzleNotice>
            </>
        );
    }
    // An opening whose puzzles can't load (offline, never opened) doesn't hold up the others.
    const items = queue.flatMap((p) => loaded.puzzles?.get(p.id) ?? []);
    const missing = queue.length - items.length;
    if (!loaded.puzzles || (items.length === 0 && loaded.failed)) {
        return (
            <Waiting
                title={title}
                message={
                    loaded.puzzles
                        ? "Couldn't load any of your puzzles. Check your connection and reload the page."
                        : "Loading your puzzles…"
                }
            />
        );
    }

    return (
        <PuzzleRun
            restarted={restarted}
            title={title}
            items={items}
            mixed
            finish={(clean) => {
                const time = new Date();
                const more = !due && pickPuzzles(progress, starred, time, 1).length > 0;
                return (
                    <PuzzleNotice
                        focus
                        title={runTitle(clean, items.length)}
                        lines={[
                            returning(
                                progress,
                                items.map((i) => i.puzzle.id),
                                time,
                            ),
                            loaded.failed && missing > 0
                                ? `${missing} more couldn't be loaded. Try again when you're online.`
                                : null,
                        ]}
                    >
                        {back}
                        {more && (
                            <Button variant="ghost" className="max-sm:h-11" onClick={onMore}>
                                More puzzles
                            </Button>
                        )}
                    </PuzzleNotice>
                );
            }}
        />
    );
}

function Waiting({ title, message }: { title: string; message?: string }) {
    return (
        <>
            <PuzzleHeading title={title} stacked />
            <PuzzlePlaceholder message={message} />
        </>
    );
}
