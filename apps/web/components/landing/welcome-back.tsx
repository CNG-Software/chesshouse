"use client";

// For returning visitors only: what's due and where they left off. Renders nothing on the
// server and on a first visit, so it never shifts the page for new visitors.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { dueKeys, duePuzzles, repertoireSlugs, useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";

export function WelcomeBack({ names }: { names: Record<string, string> }) {
    const progress = useProgress();
    const now = useNow();
    const mine = repertoireSlugs(progress).flatMap((slug) => names[slug] ?? []);
    if (
        !now ||
        (Object.keys(progress.lines).length === 0 &&
            Object.keys(progress.puzzles ?? {}).length === 0 &&
            !progress.lastOpened &&
            mine.length === 0)
    )
        return null;

    const lines = dueKeys(progress, now).length;
    const puzzles = duePuzzles(progress, now).length;
    const due = lines + puzzles;
    // "2 lines and 1 puzzle"
    const what = [
        lines > 0 ? `${lines} ${lines === 1 ? "line" : "lines"}` : [],
        puzzles > 0 ? `${puzzles} ${puzzles === 1 ? "puzzle" : "puzzles"}` : [],
    ]
        .flat()
        .join(" and ");
    const last = progress.lastOpened;
    const lastName = last ? names[last.slug] : undefined;

    return (
        <section className="animate-fade-in border-b border-border bg-card">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4">
                <p className="font-serif text-lg">
                    {due > 0
                        ? `Welcome back. ${what} ${due === 1 ? "is" : "are"} due for review.`
                        : "Welcome back. Nothing is due right now."}
                </p>
                <div className="flex flex-wrap gap-2">
                    {due > 0 && (
                        <Button asChild size="sm">
                            <Link href={lines > 0 ? "/review" : "/review/puzzles?due=1"}>
                                Review {what}
                            </Link>
                        </Button>
                    )}
                    {last && lastName && (
                        <Button asChild size="sm" variant={due > 0 ? "ghost" : "default"}>
                            <Link href={`/openings/${last.slug}`}>Continue the {lastName}</Link>
                        </Button>
                    )}
                </div>
                {mine.length > 0 && (
                    <Link
                        href="/openings?mine=1"
                        className="basis-full text-sm text-muted-foreground hover:text-foreground"
                    >
                        Your repertoire: {mine.join(", ")}
                    </Link>
                )}
            </div>
        </section>
    );
}
