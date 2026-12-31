"use client";

// "Find an opening by name": a search of the Lichess catalog. Choosing a line puts it on the
// analysis board.
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { CatalogEntry } from "@chesshouse/openings";
import type { Catalog } from "@/components/analysis/analysis-text";
import { MoveLine } from "@/components/figurine";
import { Input } from "@/components/ui/input";

const MAX_RESULTS = 40;

const sansOf = (e: CatalogEntry) =>
    e.moves
        .replace(/\d+\.\s*/g, "")
        .split(/\s+/)
        .filter(Boolean);

export function OpeningSearch({
    cat,
    onChoose,
}: {
    cat: Catalog | null; // null while it loads
    onChoose: (sans: string[]) => void;
}) {
    const [query, setQuery] = useState("");
    const results = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!cat || q.length < 2) return [];
        return cat.catalog.filter((e) => e.name.toLowerCase().includes(q)).slice(0, MAX_RESULTS);
    }, [cat, query]);

    return (
        <section aria-labelledby="search">
            <h3 id="search" className="font-display text-2xl">
                Find an opening by name
            </h3>
            <label className="relative mt-3 block">
                <span className="sr-only">Opening name</span>
                <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                />
                <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={cat ? "Najdorf, Catalan, Dragon…" : "Loading the catalog…"}
                    disabled={!cat}
                    className="pl-9 max-sm:h-11"
                />
            </label>
            {results.length > 0 && (
                <ul className="mt-3 grid max-h-96 gap-0.5 overflow-y-auto">
                    {results.map((e) => (
                        <li key={e.moves}>
                            <button
                                type="button"
                                onClick={() => onChoose(sansOf(e))}
                                className="w-full rounded px-2 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                                <span className="block">{e.name}</span>
                                <span className="block truncate font-serif text-muted-foreground">
                                    <MoveLine sans={sansOf(e)} />
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {query.trim().length >= 2 && cat && results.length === 0 && (
                <p className="mt-3 text-muted-foreground">
                    No named opening matches “{query.trim()}”. Try part of the name, like “Indian”.
                </p>
            )}
        </section>
    );
}
