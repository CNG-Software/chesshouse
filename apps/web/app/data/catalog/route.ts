// The Lichess openings catalog's names (CC0) as static JSON (/data/catalog), keyed by position
// (`nameKey` in lib/opening-names.ts, i.e. the EPD), for naming the openings of a learner's games.
// Generated at build time; fetched on demand, so no client bundle carries the catalog.
import { catalog } from "@chesshouse/openings/catalog";
import type { NameMap } from "@/lib/opening-names";

export const dynamic = "force-static";

export function GET() {
    const names: NameMap = {};
    // The catalog is sorted shallow -> deep, so for a position named twice the deeper name wins,
    // as in nameOf().
    for (const entry of catalog) names[entry.epd] = entry.name;
    return Response.json(names);
}
