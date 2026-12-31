// The lessons, as built by src/build.ts. Import the catalog from "./catalog" instead: it's
// large, and only /analysis needs it.
import data from "../generated/openings.json";
import type { Line, Opening } from "./types";

export type * from "./types";
export { lineKey } from "./keys";

export const openings = data as Opening[];

export function getOpening(slug: string): Opening | undefined {
    return openings.find((o) => o.slug === slug);
}

export function getLine(
    slug: string,
    lineId: string,
): { opening: Opening; line: Line } | undefined {
    const opening = getOpening(slug);
    const line = opening?.lines.find((l) => l.id === lineId);
    return opening && line ? { opening, line } : undefined;
}
