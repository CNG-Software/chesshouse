"use client";

// The learner's own repertoire, at the top of /openings: three slots (White, against 1.e4,
// against 1.d4) holding the openings they starred. A complete repertoire is one per slot;
// that's a gentle goal, not a rule, so a slot can hold several.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { repertoireSlugs, useProgress } from "@/lib/progress";
import { openingProgress } from "@/lib/status";
import type { OpeningSummary } from "@/lib/summaries";
import { useNow } from "@/lib/use-now";

type Shelf = { id: string; title: string; items: OpeningSummary[] };

const SLOT: Record<string, string> = {
    white: "For White",
    e4: "Against 1.e4",
    d4: "Against 1.d4",
};

export function RepertoirePanel({ shelves }: { shelves: Shelf[] }) {
    const progress = useProgress();
    const now = useNow();
    if (!now) return <div className="mt-10 min-h-12" aria-hidden />; // after mount only

    const mine = new Set(repertoireSlugs(progress));
    const slots = shelves.map((s) => ({ ...s, picked: s.items.filter((o) => mine.has(o.slug)) }));
    const filled = slots.filter((s) => s.picked.length > 0).length;

    if (mine.size === 0) {
        return (
            <p className="mt-10 min-h-12 animate-fade-in text-muted-foreground">
                Star openings to build your repertoire. You&apos;ll find them here, and on any
                device once you sign in.
            </p>
        );
    }

    return (
        <section
            aria-labelledby="my-repertoire"
            className="mt-10 animate-fade-in rounded-lg border border-border bg-card p-5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0"
        >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 id="my-repertoire" className="font-display text-2xl">
                    Your repertoire
                </h2>
                <p className="text-sm text-muted-foreground">
                    {filled === slots.length
                        ? "Your repertoire is complete."
                        : `${filled} of ${slots.length} filled`}
                </p>
            </div>
            <dl className="mt-4 grid gap-4 sm:grid-cols-3">
                {slots.map((slot) => (
                    <div key={slot.id}>
                        <dt className="text-sm text-muted-foreground max-sm:px-1">
                            {SLOT[slot.id]}
                        </dt>
                        <dd className="mt-1 max-sm:mt-1.5">
                            {slot.picked.length === 0 ? (
                                <span className="text-sm text-muted-foreground max-sm:px-1">
                                    Star an opening below to add it.
                                </span>
                            ) : (
                                <ul className="card-group grid gap-1 max-sm:gap-0 max-sm:divide-y max-sm:divide-border">
                                    {slot.picked.map((o) => {
                                        const due = openingProgress(o, progress, now).due;
                                        return (
                                            <li
                                                key={o.slug}
                                                className="max-sm:flex max-sm:items-center max-sm:pr-4 max-sm:has-[a:active]:bg-muted"
                                            >
                                                <Link
                                                    href={`/openings/${o.slug}`}
                                                    className="font-serif text-lg hover:text-primary max-sm:flex max-sm:min-h-12 max-sm:flex-1 max-sm:items-center max-sm:pl-4 max-sm:focus-visible:outline-none max-sm:focus-visible:ring-2 max-sm:focus-visible:ring-inset max-sm:focus-visible:ring-ring"
                                                >
                                                    {o.name}
                                                </Link>
                                                {due > 0 && (
                                                    <span className="ml-2 text-sm text-primary">
                                                        {due} due
                                                    </span>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </dd>
                    </div>
                ))}
            </dl>
            <Button asChild className="mt-5">
                <Link href="/review/repertoire">Drill my repertoire</Link>
            </Button>
        </section>
    );
}
