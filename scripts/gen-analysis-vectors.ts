// Parity vectors for the iPhone app's free Analysis board (Analysis/BoardPosition.swift and
// AnalysisLine.swift): chess.js, through chess.ts and apps/web/lib/analysis.ts, is the
// reference. `pnpm vectors` rewrites fixtures/analysis-vectors.json; check-scan fails when it is
// stale. It also writes fixtures/scan/reads.json, what the diagram reader answers for each test
// picture (scripts/lib/scan-fixtures.ts). Kinds:
// - moves ({fen, epd, end, moves: [{uci, san, fen}]}): every legal move of a position, by UCI,
//   with its SAN and the position after it exactly as chess.js writes them.
// - perft ({fen, depth, count}): how many positions `depth` moves reach (known totals).
// - setup ({placement, turn, castling, possible, fen, problem}): possibleCastling, fenOf and
//   positionProblem.
// - line ({start, ops: [{play: uci} | {to: ply}], expect: [{ok, at, fen, sans}]}): playMove and
//   stepTo, one expected state per op (`ok` false: refused, nothing changed).
// - drafts ({name, read | fen + orientation, ops, expect}): the position editor's rules
//   (apps/web/lib/position-edit.ts, the app's Analysis/PositionDraft.swift), the state at first
//   and then after each op. Squares are numbered from a8; a piece is a FEN letter, "" empty.
// - corners ({name, points, order, shaped} or {name, points, by, width, height, inside,
//   together}): apps/web/lib/corners.ts, the app's Scan/ScanCorners.swift.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
    START_FEN,
    epdOf,
    fenOf,
    legalUcis,
    newGame,
    positionProblem,
    possibleCastling,
    tryMove,
    type Color,
} from "../packages/shared/src/chess";
import { endOf, fenAt, freshAnalysis, playMove, stepTo } from "../apps/web/lib/analysis";
import { clockwise, isBoardShaped, keptInside, movedTogether } from "../apps/web/lib/corners";
import {
    castlingOf,
    checked,
    cleared,
    draftOfFen,
    draftOfRead,
    fenOfDraft,
    flipped,
    problemOf,
    setSquare,
    toggleCastling,
    turnedAround,
    usualStart,
    type Draft,
} from "../apps/web/lib/position-edit";
import type { Quad } from "../packages/scan/src/index";
import { READS_PATH, renderReads } from "./lib/scan-fixtures";

export const ANALYSIS_VECTORS_PATH = join(
    dirname(fileURLToPath(import.meta.url)),
    "../fixtures/analysis-vectors.json",
);

const inputOf = (uci: string) => ({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: (uci[4] ?? undefined) as "q" | undefined,
});

// The standard move-generator tests (chessprogramming.org "Perft results") and their totals.
const PERFT: [fen: string, counts: number[]][] = [
    [START_FEN, [20, 400, 8902]],
    ["r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039]],
    ["8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812]],
    ["r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [6, 264, 9467]],
    ["rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [44, 1486]],
];

const POSITIONS: string[] = [
    ...PERFT.map(([fen]) => fen),
    // en passant: allowed, pinned along the rank, and the only answer to check
    "rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3",
    "8/8/8/K2pP2r/8/8/8/7k w - d6 0 1",
    "8/8/8/2k5/3Pp3/8/8/4K3 b - d3 0 1",
    // castling through, out of and next to attacked squares; one right each
    "r3k2r/8/8/8/4r3/8/8/R3K2R w KQkq - 0 1",
    "r3k2r/8/8/8/8/5r2/8/R3K2R w KQkq - 0 1",
    "r3k2r/8/8/8/1R6/8/8/R3K2R b Kq - 0 1",
    // promotions, with capture, giving check and mate
    "1n2k3/P6P/8/8/8/8/p6p/1N2K3 w - - 0 1",
    "1n2k3/P6P/8/8/8/8/p6p/1N2K3 b - - 0 1",
    "7k/P5pp/8/8/8/8/8/K7 w - - 0 1",
    // three pieces of a kind to one square; double check
    "4k3/8/8/1Q3Q2/8/8/1Q6/4K3 w - - 0 1",
    "4k3/8/8/N3N3/8/8/8/N3K3 w - - 0 1",
    "4k3/8/5N2/8/8/8/4R3/4K3 b - - 0 1",
    // checkmate and stalemate
    "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3",
    "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1",
    // a book endgame
    "8/8/8/5p2/5P2/pP3Pk1/P1P3P1/3K4 b - - 0 1",
];

const SETUPS: [placement: string, castling: string][] = [
    ["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", "KQkq"],
    ["r3k2r/8/8/8/8/8/8/R3K1R1", "KQkq"],
    ["r3k2r/8/8/8/8/8/8/R3K2R", "Kq"],
    ["r3k2r/8/8/8/8/8/8/R3K2R", ""],
    ["4k3/8/8/8/8/8/8/8", ""],
    ["8/8/8/8/8/8/8/4K3", ""],
    ["8/8/8/8/8/8/8/8", ""],
    ["4k3/8/8/8/8/8/8/K3K3", ""],
    ["k3k3/8/8/8/8/8/8/4K3", ""],
    ["P3k3/8/8/8/8/8/8/4K3", ""],
    ["4k3/8/8/8/8/8/8/p3K3", ""],
    ["4k3/8/8/8/8/P7/PPPPPPPP/4K3", ""],
    ["4k3/pppppppp/p7/8/8/8/8/4K3", ""],
    ["4k3/8/8/8/NNNNNNNN/8/PPPPPPPP/4K3", ""],
    ["8/8/8/3kK3/8/8/8/8", ""],
    ["8/8/3k4/4K3/8/8/8/8", ""],
    ["4k3/8/8/8/8/8/8/4K2r", ""],
    ["4k2R/8/8/8/8/8/8/4K3", ""],
    ["4k2R/8/8/8/8/8/8/4K2r", ""],
    ["4k3/3P4/8/8/8/8/3p4/4K3", ""],
    ["7k/5Q2/6K1/8/8/8/8/8", ""],
];

const LINES: { name: string; start: string; ops: ({ play: string } | { to: number })[] }[] = [
    {
        name: "steps back and forward, repeats the next move, then leaves the line",
        start: START_FEN,
        ops: [
            { play: "e2e4" },
            { play: "e7e5" },
            { play: "g1f3" },
            { to: 1 },
            { play: "e7e5" },
            { to: 1 },
            { play: "c7c5" },
            { to: 9 },
            { to: -1 },
            { play: "e2e4" },
            { play: "e4e5" },
            { play: "zz" },
        ],
    },
    {
        name: "from a diagram, Black to move, with a promotion",
        start: "8/8/8/5p2/5P2/pP3Pk1/P1P3P1/3K4 b - - 0 1",
        ops: [{ play: "g3g2" }, { play: "d1d2" }, { play: "g2f3" }, { to: 0 }, { play: "g3f4" }],
    },
    {
        name: "a promotion needs its piece",
        start: "7k/P5pp/8/8/8/8/8/K7 w - - 0 1",
        ops: [{ play: "a7a8" }, { play: "a7a8n" }, { to: 0 }, { play: "a7a8q" }],
    },
];

type DraftOp =
    | { put: string; at: number }
    | { checked: number }
    | { toggle: string } // a castling right
    | { turn: Color }
    | { do: "turnAround" | "flip" | "clear" | "start" };
type DraftStart =
    // `sure`: 1 on every square not named here.
    | { read: { placement: string; fromBlack: boolean; sure: Record<number, number> } }
    | { fen: string; orientation: Color };

const HOME = "r3k2r/8/8/8/8/8/8/R3K2R";
const DRAFTS: { name: string; from: DraftStart; ops: DraftOp[] }[] = [
    {
        name: "a read: marked squares, corrected and looked at",
        from: { read: { placement: HOME, fromBlack: false, sure: { 0: 0.2, 9: 0.699, 63: 0.7 } } },
        ops: [
            { put: "q", at: 9 },
            { checked: 0 },
            { checked: 0 },
            { put: "", at: 9 },
            { put: "", at: 63 },
            { put: "R", at: 63 },
        ],
    },
    {
        name: "a read drawn from Black's side, turned round and back with its marks",
        from: {
            read: {
                placement: "6k1/5ppp/8/8/3N4/8/5PPP/6K1",
                fromBlack: true,
                sure: { 6: 0.5, 35: 0 },
            },
        },
        ops: [
            { do: "turnAround" },
            { put: "n", at: 0 },
            { do: "turnAround" },
            { do: "flip" },
            { do: "clear" },
        ],
    },
    {
        name: "a read with Black in check: Black to move",
        from: { read: { placement: "4k3/8/8/8/8/8/4R3/4K3", fromBlack: false, sure: {} } },
        ops: [{ turn: "white" }, { put: "", at: 52 }],
    },
    {
        name: "a read with White in check: White to move",
        from: { read: { placement: "4k3/4r3/8/8/8/8/8/4K3", fromBlack: false, sure: {} } },
        ops: [{ turn: "black" }],
    },
    {
        name: "a read with both kings in check, and one without kings",
        from: { read: { placement: "4k2R/8/8/8/8/8/8/4K2r", fromBlack: false, sure: {} } },
        ops: [
            { put: "", at: 4 },
            { put: "", at: 60 },
        ],
    },
    {
        name: "castling switched off stays off when the rook leaves and comes back",
        from: { fen: `${HOME} w KQkq - 0 1`, orientation: "white" },
        ops: [
            { toggle: "Q" },
            { toggle: "k" },
            { put: "", at: 56 },
            { put: "R", at: 56 },
            { toggle: "Q" },
            { turn: "black" },
        ],
    },
    {
        name: "a position that has lost rights keeps them switched off, until they're asked for",
        from: { fen: `${HOME} b Kq - 7 31`, orientation: "black" },
        ops: [{ toggle: "Q" }, { do: "flip" }, { do: "turnAround" }],
    },
    {
        // The iPhone once turned the position round here.
        name: "Black at the bottom without a picture: the same position from the other side",
        from: { fen: "4k3/8/8/8/8/8/4P3/R3K3 b Q - 0 1", orientation: "white" },
        ops: [{ do: "flip" }, { do: "flip" }],
    },
    {
        name: "clearing and the usual start keep the side at the bottom, and forget the rest",
        from: { fen: `${HOME} b - - 0 1`, orientation: "black" },
        ops: [
            { do: "clear" },
            { put: "K", at: 60 },
            { put: "k", at: 0 },
            { do: "start" },
            { put: "P", at: 3 },
            { put: "K", at: 40 },
        ],
    },
];

function draftFrom(from: DraftStart): Draft {
    if ("fen" in from) return draftOfFen(from.fen, from.orientation);
    const { placement, fromBlack, sure } = from.read;
    const corners = [0, 0, 0, 0].map(() => ({ x: 0, y: 0 })) as Quad;
    const all = Array.from({ length: 64 }, (_, i) => sure[i] ?? 1);
    return draftOfRead({ found: true, corners, placement, fromBlack, sure: all, reliable: false });
}

function draftAfter(d: Draft, op: DraftOp): Draft {
    if ("put" in op) return setSquare(d, op.at, op.put);
    if ("checked" in op) return checked(d, op.checked);
    if ("toggle" in op) return toggleCastling(d, op.toggle);
    if ("turn" in op) return { ...d, turn: op.turn };
    return { turnAround: turnedAround, flip: flipped, clear: cleared, start: usualStart }[op.do](d);
}

const draftState = (d: Draft) => ({
    fen: fenOfDraft(d),
    orientation: d.orientation,
    unsure: d.unsure.flatMap((u, i) => (u ? [i] : [])),
    rights: castlingOf(d)
        .map(({ right, on }) => `${right}${on ? "+" : "-"}`)
        .join(""),
    problem: problemOf(d),
});

type Points = [number, number][];
const pointsIn = (text: string) => text.split(" ").map((p) => p.split(",").map(Number)) as Points;
const CORNERS: [name: string, points: string][] = [
    ["in order", "100,100 400,100 400,400 100,400"],
    ["starting elsewhere", "400,400 100,400 100,100 400,100"],
    ["the other way round", "100,100 100,400 400,400 400,100"],
    ["two dragged past each other", "400,110 100,90 390,400 95,410"],
    ["a board seen at an angle", "210,130 420,155 480,390 120,340"],
    ["standing on a corner", "250,100 400,250 250,400 100,250"],
    ["low on a tall page", "60,1500 300,1250 310,1490 55,1260"],
    ["one pushed in", "100,100 400,100 180,170 100,400"],
    ["three in a line", "100,100 250,100 400,100 250,400"],
    ["all in one place", "50,50 50,50 50,50 50,50"],
    ["the shortest side", "10,10 42,10 42,42 10,42"],
    ["a side too short", "10,10 41.9,10 41.9,200 10,200"],
    ["the flattest", "0,0 100,0 140,16 40,16"],
    ["too flat", "0,0 100,0 140,15.9 40,15.9"],
];
const MOVES: [name: string, points: string, by: [number, number]][] = [
    ["freely", "100,50 300,60 310,200 90,210", [25, -30]],
    ["to the top left edge", "100,50 300,60 310,200 90,210", [-500, -500]],
    ["to the bottom right edge", "100,50 300,60 310,200 90,210", [500, 500]],
    ["along an edge", "0,0 200,0 200,200 0,200", [40, -40]],
    ["from outside", "-20,10 200,-5 410,310 30,200", [0, 0]],
];
const PAGE = { width: 400, height: 300 };
const quadOf = (points: Points): Quad => points.map(([x, y]) => ({ x, y })) as Quad;
const pointsOf = (quad: Quad): Points => quad.map((p) => [p.x, p.y]);

export function buildAnalysisVectors() {
    const cases: Record<string, unknown>[] = [];
    for (const fen of POSITIONS) {
        cases.push({
            kind: "moves",
            fen,
            epd: epdOf(newGame(fen).fen()),
            end: endOf(fen),
            moves: legalUcis(fen).map((uci) => {
                const m = tryMove(newGame(fen), inputOf(uci));
                if (!m) throw new Error(`${uci} in ${fen}`);
                return { uci: m.uci, san: m.san, fen: m.fenAfter };
            }),
        });
    }
    for (const [fen, counts] of PERFT) {
        counts.forEach((count, i) => cases.push({ kind: "perft", fen, depth: i + 1, count }));
    }
    for (const [placement, castling] of SETUPS) {
        for (const turn of ["white", "black"] as Color[]) {
            const fen = fenOf(placement, turn, castling);
            cases.push({
                kind: "setup",
                placement,
                turn,
                castling,
                possible: possibleCastling(placement),
                fen,
                problem: positionProblem(fen),
            });
        }
    }
    for (const { name, start, ops } of LINES) {
        let a = freshAnalysis(start);
        const expect = ops.map((op) => {
            const next = "to" in op ? stepTo(a, op.to) : playMove(a, inputOf(op.play));
            if (next) a = next;
            return { ok: !!next, at: a.at, fen: fenAt(a), sans: a.moves.map((m) => m.san) };
        });
        cases.push({ kind: "line", name, start, ops, expect });
    }
    for (const { name, from, ops } of DRAFTS) {
        let d = draftFrom(from);
        const expect = [draftState(d), ...ops.map((op) => draftState((d = draftAfter(d, op))))];
        cases.push({ kind: "drafts", name, ...from, ops, expect });
    }
    for (const [name, text] of CORNERS) {
        const points = pointsIn(text);
        const quad = quadOf(points);
        const [order, shaped] = [clockwise(quad), isBoardShaped(quad)];
        cases.push({ kind: "corners", name, points, order, shaped });
    }
    for (const [name, text, by] of MOVES) {
        const points = pointsIn(text);
        const quad = quadOf(points);
        const inside = pointsOf(keptInside(quad, PAGE));
        const together = pointsOf(movedTogether(quad, { x: by[0], y: by[1] }, PAGE));
        cases.push({ kind: "corners", name, points, by, ...PAGE, inside, together });
    }
    return { version: 1, generatedBy: "scripts/gen-analysis-vectors.ts", cases };
}

export const renderAnalysisVectors = () => `${JSON.stringify(buildAnalysisVectors(), null, 4)}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    writeFileSync(ANALYSIS_VECTORS_PATH, renderAnalysisVectors());
    writeFileSync(READS_PATH, renderReads());
    console.log("wrote the analysis vectors and the diagram reads");
}
