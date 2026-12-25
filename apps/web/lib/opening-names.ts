// Names a game's positions from the Lichess openings catalog (CC0): the deepest named position a
// game reached is its opening. The names come from the static /data/catalog route (keyed by
// `nameKey`), fetched once on demand, so no client bundle carries the catalog.
// The swift twin is Games/OpeningNames.swift (reads catalog-names.json from export-ios.ts),
// proven equal by the "opening" parity vectors.
import { epdOf } from "@chesshouse/shared/chess";
import type { ReplayPly } from "./game-replay";

export type NameMap = Record<string, string>; // nameKey -> full Lichess name

// The key a position is named by: FEN fields 1-4 as chess.js writes them (placement, turn,
// castling, and the en-passant square only when a pawn can take en passant), i.e. `epdOf`.
export function nameKey(fen: string): string {
    return epdOf(fen);
}

let names: Promise<NameMap | null> | null = null;

// The catalog's names, fetched once from /data/catalog (null if it can't be loaded).
export async function loadNames(): Promise<NameMap | null> {
    names ??= fetch("/data/catalog")
        .then((res) => (res.ok ? (res.json() as Promise<unknown>) : null))
        .then((data) => (data && typeof data === "object" ? (data as NameMap) : null))
        .catch(() => null)
        .then((map) => {
            if (!map) names = null; // try again next time
            return map;
        });
    return names;
}

// The deepest named position among `plies` (ply is 1-based: the move after which it's named),
// or null when none is named. `upTo` limits the search to the first `upTo` plies.
export function openingOf(
    names: NameMap,
    plies: ReplayPly[],
    upTo?: number,
): { name: string; ply: number } | null {
    for (let ply = Math.min(plies.length, upTo ?? plies.length); ply >= 1; ply--) {
        const key = nameKey(plies[ply - 1]!.fen);
        if (Object.hasOwn(names, key)) return { name: names[key]!, ply };
    }
    return null;
}

// "Sicilian Defense: Najdorf Variation" -> "Sicilian Defense" (the Opening filter's families).
export function familyOf(name: string): string {
    return name.split(":")[0]?.trim() ?? name;
}
