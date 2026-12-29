"use client";

// Loads openings' puzzles in the browser, one opening at a time, from the static JSON route
// (app/data/openings/[slug]/puzzles). For Review, which only knows after mount which it needs.
import { useEffect, useState } from "react";
import type { Puzzle } from "@chesshouse/openings";

export type OpeningPuzzles = { slug: string; name: string; puzzles: Puzzle[] };

// A puzzle with the name of the opening it belongs to.
export type LoadedPuzzle = { puzzle: Puzzle; openingName: string };

const cache = new Map<string, Promise<OpeningPuzzles>>();

function load(slug: string): Promise<OpeningPuzzles> {
    let p = cache.get(slug);
    if (!p) {
        p = fetch(`/data/openings/${encodeURIComponent(slug)}/puzzles`).then((r) => {
            if (!r.ok) throw new Error(`puzzles ${slug}: ${r.status}`);
            return r.json() as Promise<OpeningPuzzles>;
        });
        p.catch(() => cache.delete(slug)); // a failed load can be retried
        cache.set(slug, p);
    }
    return p;
}

// The puzzles of the given openings by id, or null while they load. An opening that can't be
// loaded is left out, and `failed` says so.
export function useOpeningPuzzles(slugs: string[] | null): {
    puzzles: Map<string, LoadedPuzzle> | null;
    failed: boolean;
} {
    const want = slugs ? [...new Set(slugs)].sort().join(",") : null;
    const [state, setState] = useState<{
        for: string;
        puzzles: Map<string, LoadedPuzzle>;
        failed: boolean;
    } | null>(null);

    useEffect(() => {
        if (want === null) return;
        let live = true;
        Promise.allSettled((want ? want.split(",") : []).map(load)).then((all) => {
            if (!live) return;
            const puzzles = new Map<string, LoadedPuzzle>();
            for (const r of all) {
                if (r.status === "rejected") continue;
                for (const puzzle of r.value.puzzles) {
                    puzzles.set(puzzle.id, { puzzle, openingName: r.value.name });
                }
            }
            setState({ for: want, puzzles, failed: all.some((r) => r.status === "rejected") });
        });
        return () => {
            live = false;
        };
    }, [want]);

    const current = state && state.for === want ? state : null;
    return { puzzles: current?.puzzles ?? null, failed: current?.failed ?? false };
}
