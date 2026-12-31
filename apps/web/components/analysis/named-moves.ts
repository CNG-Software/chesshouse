// "Named moves from here": the legal moves that reach a position with a name in the Lichess
// catalog, the biggest opening families first. Pure; the iPhone app sorts the same way, so
// strings are compared with plain < (no locale).
import type { CatalogEntry } from "@chesshouse/openings";
import { epdOf, legalUcis, newGame, tryMove, type MoveInput } from "@chesshouse/shared/chess";

export type NamedMove = { uci: string; san: string; name: string };
// `names`: one name per position (EPD). `sizes`: how many of those positions each family has.
export type Names = { names: Map<string, string>; sizes: Map<string, number> };

const MAX_NAMED = 12;

// "Sicilian Defense: Najdorf Variation" belongs to "Sicilian Defense".
const familyOf = (name: string) => name.split(":")[0]!.trim();

export function namesOf(catalog: readonly CatalogEntry[]): Names {
    // Sorted shallow -> deep, so for a position named twice the deeper name wins, as in nameOf().
    const names = new Map(catalog.map((e) => [e.epd, e.name]));
    const sizes = new Map<string, number>();
    for (const name of names.values()) {
        const family = familyOf(name);
        sizes.set(family, (sizes.get(family) ?? 0) + 1);
    }
    return { names, sizes };
}

export function namedMoves({ names, sizes }: Names, fen: string): NamedMove[] {
    const size = (m: NamedMove) => sizes.get(familyOf(m.name)) ?? 0;
    return legalUcis(fen)
        .flatMap((uci) => {
            const promotion = (uci[4] || undefined) as MoveInput["promotion"];
            const input = { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion };
            const move = tryMove(newGame(fen), input);
            const name = move && names.get(epdOf(move.fenAfter));
            return name ? [{ uci, san: move.san, name }] : [];
        })
        .sort((a, b) => size(b) - size(a) || compare(a.name, b.name) || compare(a.san, b.san))
        .slice(0, MAX_NAMED);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
