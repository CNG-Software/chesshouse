// Every opening's slug and puzzle ids, in content order, for Review: enough to count and pick
// with. Server only (it imports every lesson and puzzle); pass the result as a prop.
import { openings } from "@chesshouse/openings";
import { puzzleIds } from "@chesshouse/openings/puzzles";
import type { PuzzleSet } from "@/lib/progress";

export function puzzleSets(): PuzzleSet[] {
    return openings
        .map((o) => ({ slug: o.slug, ids: puzzleIds(o.slug) }))
        .filter((s) => s.ids.length > 0);
}
