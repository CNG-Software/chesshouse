"use client";

// The openings, shelved the way a repertoire is built: one for White, one against 1.e4,
// one against 1.d4. A quiet level toggle narrows the list.
import { useState } from "react";
import { OpeningRow } from "@/components/openings/opening-row";
import type { OpeningSummary } from "@/lib/summaries";
import { cn } from "@/lib/utils";

type Shelf = { id: string; title: string; items: OpeningSummary[] };
type Level = "all" | "beginner" | "intermediate";

const BLURB: Record<string, string> = {
    white: "Pick one to open with.",
    e4: "Pick one to answer 1.e4.",
    d4: "Pick one to answer 1.d4.",
};

export function Repertoire({ shelves }: { shelves: Shelf[] }) {
    const [level, setLevel] = useState<Level>("all");

    return (
        <>
            <p className="mt-6 flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
                Show
                {(["all", "beginner", "intermediate"] as const).map((l) => (
                    <button
                        key={l}
                        type="button"
                        aria-pressed={level === l}
                        onClick={() => setLevel(l)}
                        className={cn(
                            "rounded px-1.5 py-0.5 underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            level === l && "text-foreground underline decoration-primary",
                        )}
                    >
                        {l === "all" ? "every level" : l}
                    </button>
                ))}
            </p>
            {shelves.map((shelf) => {
                const items = shelf.items.filter((o) => level === "all" || o.level === level);
                return (
                    <section key={shelf.id} className="mt-12" aria-labelledby={`shelf-${shelf.id}`}>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border pb-3">
                            <h2 id={`shelf-${shelf.id}`} className="font-display text-3xl">
                                {shelf.title}
                            </h2>
                            <p className="text-sm text-muted-foreground">{BLURB[shelf.id]}</p>
                        </div>
                        {items.length > 0 ? (
                            <ul className="mt-2 divide-y divide-border/60">
                                {items.map((o) => (
                                    <li key={o.slug}>
                                        <OpeningRow opening={o} />
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="mt-4 text-muted-foreground">
                                None at this level yet. Choose every level to see them all.
                            </p>
                        )}
                    </section>
                );
            })}
        </>
    );
}
