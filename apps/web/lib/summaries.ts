// Light versions of the lessons for lists and cards: no move-by-move steps, so client
// components that only need names don't ship every position to the browser. Server-only
// (it imports every lesson); pass the results to client components as props.
import { lineKey, openings, type LineKind, type Opening } from "@chesshouse/openings";
import { uciSquares } from "@chesshouse/shared/chess";

export type LineSummary = {
    id: string;
    name: string;
    catalogName: string;
    sans: string[];
    // "sideline": a short lesson for an early deviation by the opponent. branchPly (1-based,
    // like Step.ply; 0 for main lines) is where it leaves every main line, so its branch move
    // is sans[branchPly - 1].
    kind: LineKind;
    branchPly: number;
};

export type OpeningSummary = Omit<Opening, "lines"> & {
    lines: LineSummary[];
    // The position that defines the opening (e.g. after 3.Bc4 for the Italian), the moves
    // that reach it, and the defining move as an arrow, for thumbnails and headers.
    key: { fen: string; sans: string[]; arrow: { from: string; to: string } };
};

export function summarize(o: Opening): OpeningSummary {
    const { lines, ...rest } = o;
    const first = lines.find((l) => l.kind !== "sideline") ?? lines[0]!;
    const keySteps = first.steps.slice(0, Math.max(1, first.familyPly));
    const last = keySteps[keySteps.length - 1]!;
    return {
        ...rest,
        key: { fen: last.fenAfter, sans: keySteps.map((s) => s.san), arrow: uciSquares(last.uci) },
        lines: lines.map((l) => ({
            id: l.id,
            name: l.name,
            catalogName: l.catalogName,
            sans: l.steps.map((s) => s.san),
            kind: l.kind,
            branchPly: l.branchPly,
        })),
    };
}

export function allSummaries(): OpeningSummary[] {
    return openings.map(summarize);
}

// The three shelves of a repertoire, in reading order.
export function shelves(list: OpeningSummary[]) {
    return [
        { id: "white", title: "Openings for White", items: list.filter((o) => o.side === "white") },
        {
            id: "e4",
            title: "Against 1.e4",
            items: list.filter((o) => o.side === "black" && o.against === "e4"),
        },
        {
            id: "d4",
            title: "Against 1.d4",
            items: list.filter((o) => o.side === "black" && o.against !== "e4"),
        },
    ];
}

// Line key -> opening and line names, for pages that list lines without their moves.
export function lineNames(): Record<string, { openingName: string; lineName: string }> {
    return Object.fromEntries(
        openings.flatMap((o) =>
            o.lines.map((l) => [lineKey(o.slug, l.id), { openingName: o.name, lineName: l.name }]),
        ),
    );
}
