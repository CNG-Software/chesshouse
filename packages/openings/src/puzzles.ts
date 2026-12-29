// The puzzles, as built by src/build-puzzles.ts: 30 per opening, easiest first. Large, so only
// server code and the static data route import this ("@chesshouse/openings/puzzles").
import data from "../generated/puzzles.json";
import type { Puzzle } from "./types";

const puzzles = data as Record<string, Puzzle[]>;

export function getPuzzles(slug: string): Puzzle[] {
    return puzzles[slug] ?? [];
}

// Just the ids, in order: what a page passes to the browser to count and pick with.
export function puzzleIds(slug: string): string[] {
    return getPuzzles(slug).map((p) => p.id);
}
