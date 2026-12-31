// The Lichess chess-openings catalog (CC0): ~3,600 named positions. Only /analysis loads it.
import data from "../generated/catalog.json";
import type { CatalogEntry } from "./types";

export const catalog = data as CatalogEntry[];

let byEpd: Map<string, CatalogEntry> | null = null;

// The named opening for a position, if Lichess has one. Matches by position, so
// transpositions (different move orders, same position) are found too.
export function nameOf(epd: string): CatalogEntry | undefined {
    if (!byEpd) {
        byEpd = new Map();
        for (const entry of catalog) byEpd.set(entry.epd, entry); // sorted shallow -> deep
    }
    return byEpd.get(epd);
}
