// Parity vectors for the iOS app's ProgressRules (apps/ios/CONTRACT.md, "Parity vectors").
// apps/web/lib/progress.ts is the reference: this drives its pure exports on a fake clock and
// writes what they return to fixtures/progress-vectors.json, which the Swift tests replay.
// `pnpm vectors` rewrites the file; check-progress fails when it is stale.
//
// Kinds: grade, sequence (ops on a start state, then the end state and checks against it),
// merge, parse, rows (toRow of each line equals `rows`, sorted by line_key; fromRows(rows)
// equals `state`), fromRows (malformed rows, one way only: fromRows(rows) equals `expect`), and
// repertoire (apps/web/lib/repertoire-drill.ts: `fn` is lineWeight, pickLine or continuation).
// progress.ts has no upcomingDue, so checks never carry it.
//
// "Your games" (apps/web/lib/game-insights.ts, also the reference): movetext ({pgn, expect}),
// resultOf ({code, expect}), verdict ({book, game, expect}), summarise ({book, verdicts,
// expect}) and newHoleSpots ({book, verdicts, since, expect}); optional fields are left out when
// absent. Sequences also have the ops chesscom ({username, at}: withChessCom) and gameHoles
// ({spots, through, at}: withGameHoles); every rows and fromRows case carries `chesscom` (the
// learner row's column, null when absent: fromRows' 4th argument).
//
// Replay (apps/web/lib/game-replay.ts, chess.js through chess.ts): {sans, expect}, where expect is
// [{uci, placement}] per move (placement: the FEN's first field) or null when a SAN can't be
// played. replay reads SAN strictly (canonical SAN only, with or without + and #). SANs are
// written as movetext returns them (no + or #); the null cases include the loose forms strict
// reading rejects. Each expect entry also carries `epd`: FEN fields 1-4 as chess.js writes them
// (castling rights "KQkq" or "-", and the en-passant square only when a pawn can legally take
// there), which is the key opening names are looked up by.
//
// Cloud evaluations (apps/web/lib/cloud-eval.ts, move-verdict.ts, opening-names.ts, and
// game-replay.ts's `line`), the references for the game viewer's best moves and names:
// - line ({sans, ucis, expect}): from the position after `sans`, normaliseLine(ucis) (Lichess
//   castling "e1h1" allowed) then line(); expect {ucis, sans} (SAN with + and #) or null.
// - moveVerdict ({input: {before, after, playedUci, mover, book}, expect: {verdict, lost,
//   chance?}}): verdict(input); lost = chanceLost(input) (compare with a 1e-9 tolerance), null
//   when unknown; chance = winChance(before.lines[0], mover), left out without `before`.
// - evalText ({line, expect}).
// - opening ({sans, upTo?, expect: {name, ply} | null}): openingOf over replay(sans), with the
//   names of the real catalog ({epd: name}, the /data/catalog route and catalog-names.json).
//
// The games list: record ({games: [{color, result, family}], expect: GamesRecord}, best and worst
// written as null when there are none; game-insights.ts) and thumb ({total, leftPly, namedPly,
// expect}, the plies null when absent; thumbPly in game-replay.ts).
//
// Puzzles (progress.ts), where a mark is {slug, at, solved, step, due}. States carry `puzzles`, in
// merge and parse cases too.
// - puzzle ({start, tries: [{id, slug, clean, now}], expect, end}: withPuzzle): expect[i] is the
//   state's whole `puzzles` ({id: mark}) after try i; `end` is the whole state after the last.
// - puzzlePick ({state, sets: [{slug, ids}], now, size, expect: [{id, slug}]}); size null: no limit.
// - puzzleCounts ({state, ids, now, expect: {total, solved, tried, due, waiting}}).
// - puzzleDue ({state, now, expect: [{id, slug}]}: duePuzzles).
// - puzzleRows ({rows, expect: {id: mark}, written}): expect = fromPuzzleRows(rows), and written =
//   toPuzzleRow of each mark, by puzzle_id.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Line } from "../packages/openings/src/types";
import * as progress from "../apps/web/lib/progress";
import * as insights from "../apps/web/lib/game-insights";
import { continuation, lineWeight, pickLine } from "../apps/web/lib/repertoire-drill";
import { endState, epdOf, legalUcis, newGame, trySan, tryMove } from "../packages/shared/src/chess";
import { line, placement, replay, thumbPly } from "../apps/web/lib/game-replay";
import { normaliseLine } from "../apps/web/lib/cloud-eval";
import type { CloudEval, EvalLine } from "../apps/web/lib/cloud-eval";
import { chanceLost, evalText, verdict, winChance } from "../apps/web/lib/move-verdict";
import { nameKey, openingOf } from "../apps/web/lib/opening-names";
import type { NameMap } from "../apps/web/lib/opening-names";
import { catalog } from "../packages/openings/src/catalog";
import type {
    DrillResult,
    MoveRef,
    PracticeResult,
    ProgressState,
    PuzzleSet,
} from "../apps/web/lib/progress";
import type {
    BookLine,
    Color,
    GameInput,
    GameResult,
    GameVerdict,
    HoleSpot,
} from "../apps/web/lib/game-insights";

type Progress = typeof progress;
type Insights = typeof insights;
// The cloud-evaluation modules and thumbPly, one object so check-progress can swap in mutated copies.
export type Analysis = {
    normaliseLine: typeof normaliseLine;
    line: typeof line;
    verdict: typeof verdict;
    chanceLost: typeof chanceLost;
    winChance: typeof winChance;
    evalText: typeof evalText;
    nameKey: typeof nameKey;
    openingOf: typeof openingOf;
    thumbPly: typeof thumbPly;
};
export const analysis: Analysis = {
    normaliseLine,
    line,
    verdict,
    chanceLost,
    winChance,
    evalText,
    nameKey,
    openingOf,
    thumbPly,
};
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Case = { [k: string]: Json };

export const VECTORS_PATH = join(
    dirname(fileURLToPath(import.meta.url)),
    "../fixtures/progress-vectors.json",
);

// --- Fake clock -----------------------------------------------------------------------------
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = Date.parse("2026-03-01T09:00:00.000Z");
const at = (ms = 0) => new Date(T0 + ms);
const iso = (ms = 0) => at(ms).toISOString();

// Learner moves of a made-up Italian line, by ply.
const E4: MoveRef = { ply: 0, uci: "e2e4", san: "e4" };
const NF3: MoveRef = { ply: 2, uci: "g1f3", san: "Nf3" };
const BC4: MoveRef = { ply: 4, uci: "f1c4", san: "Bc4" };
const OO: MoveRef = { ply: 6, uci: "e1g1", san: "O-O" };

const EMPTY: ProgressState = { version: 1, lines: {} };
const CLEAN = { mistakes: 0, revealed: 0 };

// Plain JSON with object keys sorted, so the file only changes when behaviour does.
function canon(v: unknown): Json {
    if (v === null || typeof v !== "object") return v as Json;
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(canon);
    const out: { [k: string]: Json } = {};
    for (const k of Object.keys(v).sort()) {
        const x = (v as Record<string, unknown>)[k];
        if (x !== undefined) out[k] = canon(x);
    }
    return out;
}

// --- "Your games" samples (also used by check-progress) ---------------------------------------

// A book line from SAN moves, checked and turned into UCI through chess.ts. `keepChecks` leaves
// + and # in the SANs (the contract strips them; one line keeps them to prove both sides are
// compared bare).
function bookLine(
    key: string,
    opening: string,
    side: Color,
    kind: BookLine["kind"],
    familyPly: number,
    moves: string,
    keepChecks = false,
): BookLine {
    const game = newGame();
    const sans: string[] = [];
    const ucis: string[] = [];
    for (const m of moves.split(" ")) {
        const move = trySan(game, m);
        if (!move) throw new Error(`sample book ${key}: ${m} is illegal`);
        sans.push(keepChecks ? move.san : move.san.replace(/[+#]/g, ""));
        ucis.push(move.uci);
    }
    return { key, slug: key.split("/")[0]!, opening, side, kind, familyPly, sans, ucis };
}

const IT = "Italian Game";
const CK = "Caro-Kann Defense";
// Two white openings that share their first four plies, with two main lines and two sidelines
// (one with its own family, reached at ply 4), and a black opening with two main lines.
export const SAMPLE_BOOK: BookLine[] = [
    bookLine("italian-game/main", IT, "white", "main", 5, "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O"),
    bookLine(
        "italian-game/pianissimo",
        IT,
        "white",
        "main",
        5,
        "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 d6 d4 exd4 cxd4 Bb4 Bd2",
    ),
    bookLine("italian-game/two-knights", IT, "white", "sideline", 5, "e4 e5 Nf3 Nc6 Bc4 Nf6 d3"),
    bookLine("italian-game/philidor", IT, "white", "sideline", 4, "e4 e5 Nf3 d6 d4"),
    bookLine("scotch-game/main", "Scotch Game", "white", "main", 5, "e4 e5 Nf3 Nc6 d4 exd4 Nxd4"),
    bookLine("caro-kann-defense/advance", CK, "black", "main", 2, "e4 c6 d4 d5 e5 Bf5 Nf3 e6"),
    bookLine("caro-kann-defense/exchange", CK, "black", "main", 2, "e4 c6 d4 d5 exd5 cxd5"),
];

// Chess.com-style PGNs: headers, clock comments, "1..." numbering, NAGs, a variation, checks,
// mates, castling and a promotion. Both games are legal (Legal's mate; a promotion, then mate).
export const SAMPLE_PGNS: { name: string; pgn: string }[] = [
    {
        name: "a Chess.com game: headers, clocks, castling, a NAG, a variation, check and mate",
        pgn: [
            '[Event "Live Chess"]',
            '[Site "Chess.com"]',
            '[Date "2026.11.02"]',
            '[Round "-"]',
            '[White "learner"]',
            '[Black "opponent"]',
            '[Result "1-0"]',
            '[TimeControl "180"]',
            '[Termination "learner won by checkmate"]',
            '[Link "https://www.chess.com/game/live/100000000001"]',
            "",
            "1. e4 {[%clk 0:02:59.9]} 1... e5 {[%clk 0:02:59.1]} 2. Nf3 {[%clk 0:02:58.7]} 2... d6",
            "{[%clk 0:02:57.5]} 3. Bc4 {[%clk 0:02:57.2]} 3... Bg4 {[%clk 0:02:55]} 4. O-O {[%clk",
            "0:02:55.8]} 4... Nc6 {[%clk 0:02:52.3]} 5. Nc3 {[%clk 0:02:53.1]} 5... g6 {[%clk",
            "0:02:49.9]} 6. Nxe5 $1 {[%clk 0:02:50]} (6. h3 Bxf3 7. Qxf3) 6... Bxd1 $4 {[%clk",
            "0:02:47.4]} 7. Bxf7+ {[%clk 0:02:48.6]} 7... Ke7 {[%clk 0:02:46]} 8. Nd5# {[%clk",
            "0:02:47.9]} 1-0",
            "",
        ].join("\n"),
    },
    {
        name: "a Chess.com game: a promotion, a nested variation, annotations and mate",
        pgn: [
            '[Event "Live Chess"]',
            '[Site "Chess.com"]',
            '[White "opponent"]',
            '[Black "learner"]',
            '[Result "0-1"]',
            "",
            "1. e4 {[%clk 0:09:58.4]} 1... d5 {[%clk 0:09:57.0]} 2. exd5 {[%clk 0:09:55.1]} 2... c6",
            "{[%clk 0:09:52.9]} 3. dxc6 {[%clk 0:09:50.0]} 3... e5!? {[%clk 0:09:45.5]} 4. cxb7",
            "{[%clk 0:09:47.2]} 4... Bc5 {[%clk 0:09:40.1]} 5. bxa8=Q?? {[%clk 0:09:30.0]} (5.",
            "bxc8=Q Qxc8 (5... Qh4 6. Qe2)) 5... Qh4! {[%clk 0:09:31.7]} 6. Qxb8 {[%clk 0:09:20.4]}",
            "6... Qxf2# {[%clk 0:09:29.9]} 0-1",
        ].join("\n"),
    },
];

// A game from the learner's side, from SAN moves as the analysis gets them (movetext output).
export const sampleGame = (
    id: string,
    endTime: string,
    color: Color,
    result: GameResult,
    moves: string,
): GameInput => ({ id, endTime, color, result, sans: moves ? moves.split(" ") : [] });

// The games behind the summarise and newHoleSpots vectors, in no particular order: twelve
// Italian games (more than RECENT), Caro-Kann, Scotch and games outside the book.
export function sampleGames(): GameInput[] {
    const day = (n: number) => new Date(Date.parse("2026-11-01T12:00:00.000Z") + n * DAY);
    const g = (n: number, color: Color, result: GameResult, moves: string) =>
        sampleGame(`https://example.test/game/${n}`, day(n).toISOString(), color, result, moves);
    const IT8 = "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6";
    return [
        g(9, "white", "loss", `${IT8} d4 exd4`), // left at ply 8 with d4
        g(2, "white", "loss", `${IT8} d4`),
        g(14, "white", "win", `${IT8} Ng5 O-O`), // left at ply 8 with Ng5
        g(5, "white", "loss", `${IT8} Ng5`),
        g(11, "white", "draw", "e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6"), // left at ply 6, once
        g(3, "white", "loss", "e4 e5 Nf3 d6 Bc4 Be7"), // the Philidor sideline, left at ply 4
        g(12, "white", "win", "e4 e5 Nf3 d6 Bc4"),
        g(7, "white", "win", "e4 e5 Nf3 Nc6 Bc4 Be7 d3"), // opponents leave at ply 5
        g(1, "white", "loss", "e4 e5 Nf3 Nc6 Bc4 Be7"),
        g(13, "white", "win", "e4 e5 Nf3 Nc6 Bc4 h6 c3"),
        g(6, "white", "win", "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7"), // the Two Knights to its end
        g(4, "white", "draw", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3"), // ends inside the line
        g(8, "black", "loss", "e4 c6 d4 d5 e5 c5 c3"), // left at ply 5 with c5
        g(15, "black", "draw", "e4 c6 d4 d5 e5 c5"),
        g(10, "black", "win", "e4 c6 Nc3 d5"), // the opponent leaves at ply 2
        g(16, "black", "loss", "e4 c6 d4 d5 exd5 cxd5 c4"), // the Exchange to its end
        g(17, "white", "win", "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5"), // Scotch, to its end
        g(18, "black", "loss", "e4 e5 Nf3 Nc6 Bc4"), // as Black: not ours
        g(19, "white", "draw", "d4 d5 c4"), // not ours
    ];
}

// --- Replay samples (also used by check-progress) --------------------------------------------

// Hand-made games for the replay vectors, by feature. `fails` marks a game that must not replay:
// its first unplayable SAN is its last one, or the one at index `badAt`.
export const REPLAY_GAMES: {
    name: string;
    group: string;
    moves: string;
    fails?: true;
    badAt?: number;
}[] = [
    {
        group: "castling",
        name: "O-O for both sides",
        moves: "e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 O-O",
    },
    {
        group: "castling",
        name: "O-O-O for both sides",
        moves: "d4 d5 Nc3 Nc6 Bf4 Bf5 Qd2 Qd7 O-O-O O-O-O",
    },
    { group: "en passant", name: "en passant by White", moves: "e4 a6 e5 d5 exd6" },
    { group: "en passant", name: "en passant by Black", moves: "a3 e5 a4 e4 d4 exd3" },
    {
        group: "en passant",
        name: "a double push no pawn can take: no en-passant square",
        moves: "e4 e5 d4 Nc6 c4 h6",
    },
    {
        group: "en passant",
        name: "the only pawn that could take en passant is pinned: no en-passant square",
        moves: "e4 d5 exd5 Qxd5 d4 e5 dxe5 Qe6 Nf3 f5 Be2",
    },
    {
        group: "en passant",
        name: "the same push with the pawn free: an en-passant square, not taken",
        moves: "e4 d5 exd5 Qxd5 d4 e5 dxe5 Qa5 c3 f5 Nf3",
    },
    ...(["Q", "R", "B", "N"] as const).map((piece) => ({
        group: "promotion",
        name: `a capture-promotion to ${piece} by White`,
        moves: `a4 b5 axb5 a6 bxa6 Bb7 axb7 Nc6 bxa8=${piece}`,
    })),
    ...(["Q", "N"] as const).map((piece) => ({
        group: "promotion",
        name: `a promotion to ${piece} by White`,
        moves: `h4 g5 hxg5 h6 gxh6 Nf6 h7 Rg8 h8=${piece}`,
    })),
    ...(["R", "B"] as const).map((piece) => ({
        group: "promotion",
        name: `a promotion to ${piece} by Black`,
        moves: `a3 h5 g4 hxg4 h3 gxh3 Nf3 h2 Rg1 h1=${piece}`,
    })),
    ...(["Q", "N"] as const).map((piece) => ({
        group: "promotion",
        name: `a capture-promotion to ${piece} by Black`,
        moves: `a3 h5 g4 hxg4 h3 gxh3 Nf3 h2 Rg1 hxg1=${piece}`,
    })),
    { group: "disambiguation", name: "by file (Nbd2)", moves: "Nf3 d5 d3 e5 Nbd2" },
    {
        group: "disambiguation",
        name: "by rank (N5e4)",
        moves: "Nc3 a6 Nf3 a5 Nd4 a4 Nb3 h6 Nc5 h5 N5e4",
    },
    {
        group: "disambiguation",
        name: "by square (Nb1d2, a third knight from a promotion)",
        moves:
            "a4 b5 axb5 a6 bxa6 Bb7 axb7 Nc6 bxa8=N h6 Nb6 h5 Nc4 g6 Na5 g5 Nb3 e6 e3 d6 d4 Nf6 " +
            "Bd3 Ng8 Ne2 Nf6 Ng3 Ng8 Nf1 Nf6 Nb1d2",
    },
    {
        group: "pin",
        name: "a pinned knight makes Ne2 need no file (it's the g1 knight)",
        moves: "e4 e5 Nc3 Bb4 d3 d6 Ne2",
    },
    {
        group: "pin",
        name: "the pinned knight can't move (Nce2)",
        moves: "e4 e5 Nc3 Bb4 d3 d6 Nce2",
        fails: true,
    },
    {
        group: "suffixes",
        name: "checks and mate written without + and #",
        moves: "e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7",
    },
    {
        group: "suffixes",
        name: "a check by a pawn and by a bishop, then the king steps out",
        moves: "e4 d5 exd5 Qxd5 Nc3 Qe5 Be2 Qxe2 Ngxe2 e6 d4 Bb4 Bd2 Bxc3 Bxc3 Nf6 d5 exd5 Bxf6 gxf6",
    },
    {
        group: "unreadable",
        name: "an unreadable SAN mid-game, then a good one",
        moves: "e4 e5 Zz9 Nc6",
        fails: true,
        badAt: 2,
    },
    ...(
        [
            ["a king move too far", "e4 e5 Ke3"],
            ["no knight reaches f6", "Nf6"],
            ["an ambiguous SAN (two knights reach d2)", "Nf3 d5 d3 e5 Nd2"],
            ["a promotion without its piece", "h4 g5 hxg5 h6 gxh6 Nf6 h7 Rg8 h8"],
            ["castling through check (f1 is attacked)", "g3 b6 Bg2 Ba6 Nf3 e6 e4 Nc6 O-O"],
            ["castling into check (g1 is attacked)", "e4 e5 f4 Bc5 Nf3 d6 Be2 Nc6 O-O"],
            ["an over-disambiguated SAN (Nbd2, only one knight reaches d2)", "d4 d5 Nbd2"],
            ["the null move", "e4 --"],
            ["castling written with zeros", "e4 e5 Nf3 Nc6 Bc4 Bc5 0-0"],
            ["a move in UCI", "e2e4"],
            ["a capture without its x", "e4 e5 Bc4 Nc6 Qh5 Nf6 Qf7"],
            ["a lowercase piece", "e4 e5 nf3"],
        ] as const
    ).map(([name, moves]) => ({ group: "unreadable", name, moves, fails: true as const })),
];

// --- Cloud-evaluation samples (also used by check-progress) ----------------------------------

const sp = (moves: string) => (moves ? moves.split(" ") : []);
const ITALIAN = sp("e4 e5 Nf3 Nc6 Bc4 Bc5");
const QUEENSIDE = sp("d4 d5 Nc3 Nc6 Bf4 Bf5 Qd2 Qd7");

// [name, sans to the position, the line from it (Lichess style allowed)].
export const LINE_CASES: [string, string[], string[]][] = [
    ["O-O for both, as king-takes-rook", ITALIAN, sp("e1h1 g8f6 d2d3 e8h8")],
    ["O-O-O for both, as king-takes-rook", QUEENSIDE, sp("e1a1 e8a8")],
    ["O-O for both, in standard UCI", ITALIAN, sp("e1g1 g8f6 d2d3 e8g8")],
    ["O-O-O for both, in standard UCI", QUEENSIDE, sp("e1c1 e8c8")],
    [
        "O-O for White, O-O-O for Black, mixed forms",
        QUEENSIDE,
        sp("e2e3 e8a8 g1f3 e7e6 f1e2 a7a6 e1h1"),
    ],
    ["castling deeper in the line", sp("e4 e5 Nf3 Nc6"), sp("f1c4 f8c5 e1h1 g8f6 d2d3 e8h8")],
    ["castling with a piece in the way", sp("e4 e5 Nf3 Nc6"), sp("e1h1")],
    [
        "castling after the king has moved and come back",
        sp("e4 e5 Ke2 Ke7 Ke1 Ke8"),
        sp("g1f3 g8f6 e1h1"),
    ],
    ["the king onto h1 with no rook there", sp("e4 e5 Nf3 Nc6 Bc4 Bc5 Rg1 Nf6"), sp("e1h1")],
    [
        "the king to g1 with no rook on h1",
        sp("e4 e5 Nf3 Nc6 Bc4 Bc5 Rg1 Nf6 Rh1 d6 Ke2 Bg4 Ke1 Be6"),
        sp("e1g1"),
    ],
    [
        "a king's own move along the back rank",
        sp("e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 Re1 d6"),
        sp("g1h1 c8g4 h1g1"),
    ],
    ["a capture-promotion to a queen", sp("a4 b5 axb5 a6 bxa6 Bb7"), sp("a6b7 g8f6 b7a8q")],
    ["an underpromotion to a knight", sp("a4 b5 axb5 a6 bxa6 Bb7"), sp("a6b7 g8f6 b7a8n")],
    ["a capture-promotion to a rook by Black", sp("a3 h5 g4 hxg4 h3 gxh3 Nf3 h2 Rg1"), sp("h2g1r")],
    ["a promotion to a bishop by Black", sp("a3 h5 g4 hxg4 h3 gxh3 Nf3 h2 Rg1"), sp("h2h1b")],
    ["a promotion without its piece", sp("a4 b5 axb5 a6 bxa6 Bb7"), sp("a6b7 g8f6 b7a8")],
    ["a promotion letter on a move that isn't one", [], sp("e2e4q")],
    ["check", sp("e4 e5 Nf3 d6 Bc4 Bg4"), sp("c4f7")],
    ["mate", sp("e4 e5 Bc4 Nc6"), sp("d1h5 g8f6 h5f7")],
    ["en passant", sp("e4 a6 e5 d5"), sp("e5d6 c7d6")],
    ["an illegal move mid-line", [], sp("e2e4 e7e5 e4e5 g8f6")],
    ["a move that isn't UCI", [], sp("e2e4 O-O")],
    ["a square off the board", [], sp("e2e9")],
    ["an empty line", [], []],
];

// The played move's chance for `mover` when the best line's is `best`: the integer centipawn
// pairs (White's view) whose drops sit just at-or-above and just below `edge`.
function edgeCps(edge: number, bestCp: number, mover: "white" | "black"): [number, number] {
    const view = mover === "white" ? 1 : -1;
    const best = winChance({ ucis: [], cp: bestCp }, mover);
    for (let d = 1; d < 2000; d++) {
        const cp = bestCp - view * d;
        const drop = best - winChance({ ucis: [], cp }, mover);
        if (drop >= edge) {
            const prev = cp + view;
            const below = best - winChance({ ucis: [], cp: prev }, mover);
            // Far enough from the edge that another platform's exp can't flip the band.
            if (drop - edge < 1e-9 || edge - below < 1e-9) throw new Error("edge too close");
            return [cp, prev];
        }
    }
    throw new Error("no edge");
}

type VerdictInput = Parameters<typeof verdict>[0];

export function verdictCases(): [string, VerdictInput][] {
    const ev = (depth: number, ...lines: EvalLine[]): CloudEval => ({ depth, lines });
    const l = (ucis: string, value: { cp: number } | { mate: number }): EvalLine => ({
        ucis: sp(ucis),
        ...value,
    });
    const out: [string, VerdictInput][] = [];
    const v = (
        name: string,
        before: CloudEval | null,
        after: CloudEval | null,
        playedUci: string,
        mover: "white" | "black" = "white",
        book = false,
    ) => out.push([name, { before, after, playedUci, mover, book }]);
    const start = ev(
        40,
        l("e2e4 e7e5", { cp: 30 }),
        l("d2d4 d7d5", { cp: 25 }),
        l("g1f3", { cp: 20 }),
    );
    v("book, with no evaluations", null, null, "e2e4", "white", true);
    v(
        "book, whatever the evaluations say",
        ev(30, l("g1f3", { cp: 20 })),
        ev(30, l("e7e5", { cp: 900 })),
        "f2f3",
        "white",
        true,
    );
    v("no evaluation before the move", null, ev(30, l("e7e5", { cp: 30 })), "e2e4");
    v("the best move", start, null, "e2e4");
    v(
        "the best move, as Black",
        ev(35, l("c7c5 g1f3", { cp: 40 }), l("e7e5", { cp: 45 })),
        null,
        "c7c5",
        "black",
    );
    v("the second line, a small drop", start, null, "d2d4");
    v("the third line", start, ev(30, l("e7e5", { cp: -500 })), "g1f3");
    v(
        "the played move's own line wins over the position after it",
        ev(30, l("d2d4", { cp: 30 }), l("a2a3", { cp: -300 })),
        ev(30, l("e7e5", { cp: 30 })),
        "a2a3",
    );
    v(
        "not in the lines: the best line after it, as White",
        start,
        ev(28, l("e7e5 g1f3", { cp: -60 })),
        "b1c3",
    );
    v(
        "not in the lines: the best line after it, as Black",
        ev(28, l("e7e5", { cp: 30 })),
        ev(28, l("d2d4", { cp: 140 })),
        "a7a6",
        "black",
    );
    v("not in the lines and nothing after: unknown", start, null, "h2h4");
    v("better than the best line after it: no drop", start, ev(28, l("e7e5", { cp: 90 })), "b1c3");
    for (const [edge, word] of [
        [0.05, "inaccuracy"],
        [0.1, "mistake"],
        [0.15, "blunder"],
    ] as const) {
        for (const [mover, bestCp] of [
            ["white", 0],
            ["white", 120],
            ["black", -40],
            ["black", 200],
        ] as const) {
            const [at, below] = edgeCps(edge, bestCp, mover);
            const before = (cp: number) =>
                ev(30, l("g1f3", { cp: bestCp }), l("b1c3", { cp: bestCp - 5 }), l("a2a3", { cp }));
            const tag = `${mover}, best ${bestCp}`;
            v(`just past the ${word} edge (${edge}), ${tag}`, before(at), null, "a2a3", mover);
            v(
                `just short of the ${word} edge (${edge}), ${tag}`,
                before(below),
                null,
                "a2a3",
                mover,
            );
        }
    }
    v(
        "a mate for the mover, missed for +5",
        ev(40, l("d1h5", { mate: 3 }), l("g1f3", { cp: 500 })),
        null,
        "g1f3",
    );
    v(
        "a mate for the mover, missed for +12",
        ev(40, l("d1h5", { mate: 3 })),
        ev(40, l("e7e5", { cp: 1200 })),
        "g1f3",
    );
    v(
        "a slower mate is no drop",
        ev(40, l("d1h5", { mate: 2 }), l("g1f3", { mate: 5 })),
        null,
        "g1f3",
    );
    v(
        "walking into a mate",
        ev(40, l("g1f3", { cp: 50 })),
        ev(40, l("d8h4", { mate: -1 })),
        "f2f3",
    );
    v(
        "walking into a mate, as Black",
        ev(40, l("g8f6", { cp: -20 })),
        ev(40, l("d1h5", { mate: 2 })),
        "g7g5",
        "black",
    );
    v(
        "a mate for Black, missed for a pawn",
        ev(40, l("d8h4", { mate: -1 }), l("g8f6", { cp: -100 })),
        null,
        "g8f6",
        "black",
    );
    v(
        "already lost: the mate against is no worse",
        ev(40, l("g1f3", { mate: -3 })),
        ev(40, l("d8h4", { mate: -1 })),
        "a2a3",
    );
    v(
        "a mate given up for a lost position, as White",
        ev(40, l("d1h5", { mate: 4 })),
        ev(40, l("e7e5", { cp: -300 })),
        "a2a3",
    );
    return out;
}

export const EVAL_TEXT_CASES: [string, EvalLine][] = [
    ...[0, 4, 5, -4, -5, 14, 15, -15, 25, -25, 35, 149, 150, -1234, 9999].map(
        (cp): [string, EvalLine] => [`${cp} centipawns`, { ucis: ["e2e4"], cp }],
    ),
    ...[1, 4, 12, -1, -2, -15].map((mate): [string, EvalLine] => [
        `mate in ${mate}`,
        { ucis: ["e2e4"], mate },
    ]),
];

// [name, moves, upTo].
export const OPENING_CASES: [string, string, number?][] = [
    ["the Najdorf", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O"],
    ["the Najdorf by transposition", "Nf3 c5 e4 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6"],
    ["a Queen's Gambit by an English order", "c4 e6 Nc3 d5 d4 Nf6"],
    ["leaving book early", "e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6 Ne2 Bg7 Nbc3 d6 d3 Bg4 Qg3 h5 h4 Nd4"],
    ["a first move only", "a3"],
    ["an empty game", ""],
    ["the Najdorf cut off at ply 6", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6", 6],
    ["upTo 0", "e4 c5", 0],
    ["upTo past the end", "e4 c5 Nf3", 40],
    [
        "the deepest name, at ply 36",
        "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5 exd5 Nxd5 Nxe5 Nxe5 Rxe5 c6 " +
            "d4 Bd6 Re1 Qh4 g3 Qh3 Be3 Bg4 Qd3 Rae8 Nd2 Re6 a4 Qh5 axb5 axb5",
    ],
    ["a name whose key has an en-passant square (the Old Benoni)", "d4 c5 d5 e5 h3 h6"],
    ["the Czech Benoni by transposition, en-passant square and all", "c4 c5 d4 Nf6 d5 e5"],
];

// --- Games-list samples (also used by check-progress) ----------------------------------------

type RecordGame = Parameters<typeof insights.record>[0][number];

// Games in one opening and colour: `wins`, then `draws`, then `losses` of them.
function played(
    family: string | null,
    color: Color,
    wins: number,
    draws: number,
    losses: number,
): RecordGame[] {
    const some = (n: number, result: GameResult) =>
        Array.from({ length: n }, () => ({ color, result, family }));
    return [...some(wins, "win"), ...some(draws, "draw"), ...some(losses, "loss")];
}

export const RECORD_CASES: { name: string; games: RecordGame[] }[] = [
    { name: "no games", games: [] },
    {
        name: "games without a name count in the totals only",
        games: [...played(null, "white", 4, 1, 1), ...played(null, "black", 0, 2, 4)],
    },
    {
        name: "four games are too few, five are enough",
        games: [
            ...played("Vienna Game", "white", 4, 0, 0),
            ...played("Italian Game", "white", 3, 0, 2),
            ...played("French Defense", "black", 2, 0, 3),
            ...played("Dutch Defense", "black", 0, 0, 4),
        ],
    },
    {
        name: "a draw counts half",
        games: [
            ...played("Scotch Game", "white", 0, 5, 0),
            ...played("Ruy Lopez", "white", 2, 0, 3),
            ...played("Slav Defense", "black", 3, 0, 2),
        ],
    },
    {
        name: "one family with each colour is two openings",
        games: [
            ...played("Sicilian Defense", "black", 1, 0, 4),
            ...played("Sicilian Defense", "white", 4, 0, 1),
        ],
    },
    {
        name: "equal scores go to more games",
        games: [
            ...played("Caro-Kann Defense", "black", 4, 0, 1),
            ...played("Vienna Game", "white", 8, 0, 2),
            ...played("Dutch Defense", "black", 1, 0, 4),
            ...played("Scotch Game", "white", 1, 2, 7),
        ],
    },
    {
        name: "equal scores and games go to the first name, then White",
        games: [
            ...played("Vienna Game", "white", 4, 0, 1),
            ...played("English Opening", "black", 4, 0, 1),
            ...played("English Opening", "white", 3, 2, 0),
            ...played("Scotch Game", "white", 1, 0, 4),
            ...played("Dutch Defense", "black", 0, 2, 3),
            ...played("Dutch Defense", "white", 1, 0, 4),
        ],
    },
    {
        name: "one opening with enough games is neither best nor worst",
        games: [
            ...played("Italian Game", "white", 5, 1, 1),
            ...played("French Defense", "black", 0, 0, 3),
        ],
    },
    {
        name: "two openings with equal scores: neither best nor worst",
        games: [
            ...played("Italian Game", "white", 3, 0, 2),
            ...played("French Defense", "black", 4, 4, 2),
        ],
    },
    { name: "a mixed set of 160 random games", games: randomRecordGames(3000, 160) },
];

// Seeded random games over a few families, about one in eight without a name.
function randomRecordGames(seed: number, count: number): RecordGame[] {
    const rand = seeded(seed);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
    const families = [
        "Sicilian Defense",
        "Italian Game",
        "Caro-Kann Defense",
        "Grünfeld Defense",
        "Queen's Gambit Declined",
        "King's Indian Defense",
        "Ruy Lopez",
        null,
    ] as const;
    return Array.from({ length: count }, () => ({
        family: pick(families),
        color: pick(["white", "black"] as const),
        result: pick(["win", "win", "win", "draw", "loss", "loss"] as const),
    }));
}

// [name, total, leftPly, namedPly].
export const THUMB_CASES: [string, number, number | null, number | null][] = [
    ["the move that left our line wins over a later name", 40, 6, 9],
    ["the move that left our line wins over an earlier name", 40, 8, 5],
    ["the first move left our line", 40, 0, 2],
    ["left our line, no name", 40, 4, null],
    ["the last move left our line", 9, 8, null],
    ["a name only", 40, null, 5],
    ["neither: the final position", 40, null, null],
    ["an exit past the end", 5, 7, null],
    ["a name past the end", 3, null, 6],
    ["no moves", 0, null, null],
    ["no moves, with an exit", 0, 0, null],
    ["no moves, with a name", 0, null, 3],
];

// Seeded random legal games through chess.ts (mulberry32): uniform, except that a castling,
// en passant or promotion move, when there is one, is picked more often. Stops at the end of the game or at
// `plies`. SANs are returned bare (no + or #), as movetext gives them. Memoised: check-progress
// builds the vectors once per mutant.
const randomGames = new Map<string, string[]>();
export function randomGame(seed: number, plies: number): string[] {
    const key = `${seed}/${plies}`;
    const known = randomGames.get(key);
    if (known) return known;
    let a = seed >>> 0;
    const rand = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const game = newGame();
    const sans: string[] = [];
    while (sans.length < plies && !endState(game).over) {
        const fen = game.fen();
        const moves = legalUcis(fen).map((uci) => {
            const san = tryMove(newGame(fen), {
                from: uci.slice(0, 2),
                to: uci.slice(2, 4),
                promotion: (uci[4] as "q" | "r" | "b" | "n" | undefined) ?? undefined,
            })!.san;
            return { uci, san };
        });
        // En passant: a pawn capture (exd6) onto a square that is empty before the move.
        const ranks = fen
            .split(" ")[0]!
            .split("/")
            .map((r) => r.replace(/\d/g, (n) => ".".repeat(+n)));
        const empty = (sq: string) => ranks[8 - Number(sq[1])]![sq.charCodeAt(0) - 97] === ".";
        const special = moves.filter(
            (m) =>
                m.san.includes("=") ||
                m.san.startsWith("O-O") ||
                (/^[a-h]x/.test(m.san) && empty(m.uci.slice(2, 4))),
        );
        const pool = special.length && rand() < 0.6 ? special : moves;
        const pick = pool[Math.floor(rand() * pool.length)]!;
        trySan(game, pick.san);
        sans.push(pick.san.replace(/[+#]/g, ""));
    }
    randomGames.set(key, sans);
    return sans;
}

export function renderVectors(doc: Json): string {
    return JSON.stringify(doc, null, 2) + "\n";
}

// The catalog's names as the /data/catalog route serves them (later, deeper entries win).
let catalogNames: NameMap | null = null;
export function namesMap(): NameMap {
    if (!catalogNames) {
        catalogNames = {};
        for (const entry of catalog) catalogNames[entry.epd] = entry.name;
    }
    return catalogNames;
}

// A seeded generator (mulberry32), as randomGame uses.
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// The position after a game's SANs (from the start), as a FEN.
export function fenAfter(sans: string[]): string {
    const game = newGame();
    for (const san of sans) {
        if (!trySan(game, san)) throw new Error(`fenAfter: can't play ${san} in ${sans.join(" ")}`);
    }
    return game.fen();
}

// A random line of up to `moves` legal moves from `fen`, written the way Lichess writes a
// principal variation: castling as king-takes-rook (e1g1 -> e1h1).
function randomPv(fen: string, moves: number, rand: () => number): string[] {
    const game = newGame(fen);
    const out: string[] = [];
    while (out.length < moves && !endState(game).over) {
        const all = legalUcis(game.fen());
        const castles = all.filter((u) => /^e1[gc]1$|^e8[gc]8$/.test(u) && isKing(game.fen(), u));
        const pool = castles.length && rand() < 0.6 ? castles : all;
        const uci = pool[Math.floor(rand() * pool.length)]!;
        const promotion = uci[4] as "q" | "r" | "b" | "n" | undefined;
        tryMove(game, {
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            ...(promotion ? { promotion } : {}),
        });
        const lichess = castles.includes(uci)
            ? uci.slice(0, 2) + (uci[2] === "g" ? "h" : "a") + uci[3]
            : uci;
        out.push(lichess);
    }
    return out;
}

// Whether the piece on the UCI's from-square is a king (to tell castling from a rook move).
function isKing(fen: string, uci: string): boolean {
    const rows = fen.split(" ")[0]!.split("/");
    const row = rows[8 - Number(uci[1])]!.replace(/\d/g, (n) => ".".repeat(+n));
    return row[uci.charCodeAt(0) - 97]?.toUpperCase() === "K";
}

export function buildVectors(
    p: Progress = progress,
    g: Insights = insights,
    a: Analysis = analysis,
): Json {
    const cases: Case[] = [];

    // --- Sequences --------------------------------------------------------------------------
    function status(s: ProgressState, key: string, now: Date): Json {
        const st = p.statusOf(s.lines[key], now);
        if (st.kind === "new") return { kind: "new" };
        if (st.kind === "due") return { kind: "due", date: st.since.toISOString() };
        return { kind: "scheduled", date: st.due.toISOString(), state: st.state };
    }
    function check(s: ProgressState, now: Date, extraKeys: string[]): Json {
        const keys = [...Object.keys(s.lines), ...extraKeys].sort();
        return {
            at: now.toISOString(),
            dueKeys: p.dueKeys(s, now),
            troubleSpots: canon(p.troubleSpots(s)),
            status: Object.fromEntries(keys.map((k) => [k, status(s, k, now)])),
        };
    }

    type Builder = {
        readonly s: ProgressState;
        drill(key: string, now: Date, r: DrillResult): void;
        practice(key: string, now: Date, r: PracticeResult): void;
        learned(key: string, now: Date): void;
        opened(slug: string, now: Date): void;
        repertoire(slug: string, on: boolean, now: Date): void;
        dropTrouble(key: string, ply: number, now: Date): void;
        chesscom(username: string | null, now: Date): void;
        gameHoles(spots: HoleSpot[], through: string, now: Date): void;
        due(key: string): Date; // the line's current due date
    };
    // `run` applies the ops and returns the times to check the end state at.
    function sequence(
        name: string,
        start: ProgressState,
        run: (b: Builder) => Date[],
        extraKeys: string[] = [],
    ): void {
        let s = start;
        const ops: Json[] = [];
        const b: Builder = {
            get s() {
                return s;
            },
            drill(key, now, r) {
                s = p.withDrill(s, key, r, now);
                ops.push({
                    op: "drill",
                    key,
                    at: now.toISOString(),
                    result: canon({ missed: [], played: [], ...r }),
                });
            },
            practice(key, now, r) {
                s = p.withPractice(s, key, r, now);
                ops.push({ op: "practice", key, at: now.toISOString(), result: canon(r) });
            },
            learned(key, now) {
                s = p.withLearned(s, key, now);
                ops.push({ op: "learned", key, at: now.toISOString() });
            },
            opened(slug, now) {
                s = p.withOpened(s, slug, now);
                ops.push({ op: "opened", slug, at: now.toISOString() });
            },
            repertoire(slug, on, now) {
                s = p.withRepertoire(s, slug, on, now);
                ops.push({ op: "repertoire", slug, on, at: now.toISOString() });
            },
            dropTrouble(key, ply, now) {
                s = p.withoutTrouble(s, key, ply, now);
                ops.push({ op: "dropTrouble", key, ply, at: now.toISOString() });
            },
            chesscom(username, now) {
                s = p.withChessCom(s, username, now);
                ops.push({ op: "chesscom", username, at: now.toISOString() });
            },
            gameHoles(spots, through, now) {
                s = p.withGameHoles(s, spots, through, now);
                ops.push({ op: "gameHoles", spots: canon(spots), through, at: now.toISOString() });
            },
            due(key) {
                const card = s.lines[key]?.card;
                if (!card) throw new Error(`${name}: ${key} has no card`);
                return new Date(card.due);
            },
        };
        const times = run(b);
        cases.push({
            name,
            kind: "sequence",
            start: canon(start),
            ops,
            expect: canon(s),
            checks: times.map((t) => check(s, t, extraKeys)),
        });
    }

    const K = "italian-game/main";
    const K2 = "italian-game/evans";
    const K3 = "caro-kann-defense/advance";
    const before = (d: Date) => new Date(d.getTime() - 1);

    // First drills, one per grade.
    for (const [label, r] of [
        ["clean (Good)", CLEAN],
        ["one mistake (Hard)", { mistakes: 1, revealed: 0 }],
        ["two mistakes (Again)", { mistakes: 2, revealed: 0 }],
        ["a revealed move (Again)", { mistakes: 0, revealed: 1 }],
    ] as const) {
        sequence(
            `first drill, ${label}, sets learnedAt and schedules the card`,
            EMPTY,
            (b) => {
                b.drill(K, at(), { ...r });
                return [at(), before(b.due(K)), b.due(K), at(30 * DAY)];
            },
            ["never/drilled"],
        );
    }

    sequence("learned only: still new, and learning again moves learnedAt", EMPTY, (b) => {
        b.learned(K, at());
        b.learned(K, at(2 * DAY));
        return [at(3 * DAY)];
    });

    sequence("learned, then drilled later: learnedAt stays the learn time", EMPTY, (b) => {
        b.learned(K, at());
        b.drill(K, at(HOUR), CLEAN);
        return [at(HOUR)];
    });

    sequence("clean reviews at each due date space the line out", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        for (let i = 0; i < 7; i++) b.drill(K, b.due(K), CLEAN);
        return [before(b.due(K)), b.due(K)];
    });

    sequence("Hard at each due date", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0 });
        for (let i = 0; i < 5; i++) b.drill(K, b.due(K), { mistakes: 1, revealed: 0 });
        return [b.due(K)];
    });

    sequence("Again at each due date stays in learning", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 3, revealed: 0 });
        for (let i = 0; i < 3; i++) b.drill(K, b.due(K), { mistakes: 2, revealed: 0 });
        return [before(b.due(K))];
    });

    sequence("a lapse after reaching review: relearning, then back to review", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        for (let i = 0; i < 4; i++) b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), { mistakes: 2, revealed: 1 });
        const relearning = before(b.due(K));
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        return [relearning, before(b.due(K)), b.due(K)];
    });

    sequence("a lapse leaves a reviewed line in relearning", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        for (let i = 0; i < 3; i++) b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), { mistakes: 1, revealed: 1 });
        return [before(b.due(K)), b.due(K)];
    });

    sequence("mixed grades: Good, Hard, Again, Good, Good", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.drill(K, b.due(K), { mistakes: 1, revealed: 0 });
        b.drill(K, b.due(K), { mistakes: 0, revealed: 2 });
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        return [b.due(K)];
    });

    sequence("drilled again before it is due", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.drill(K, at(MIN / 2), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, new Date(b.due(K).getTime() - DAY), CLEAN);
        return [at(DAY)];
    });

    sequence("drilled long after it was due", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, new Date(b.due(K).getTime() + 20 * DAY), CLEAN);
        b.drill(K, new Date(b.due(K).getTime() + 90 * DAY), { mistakes: 1, revealed: 0 });
        return [b.due(K)];
    });

    // Trouble spots.
    sequence("trouble: misses add a spot and count up; clean passes count", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [NF3], played: [E4, NF3, BC4] });
        b.drill(K, at(HOUR), { mistakes: 1, revealed: 0, missed: [NF3], played: [E4, NF3] });
        b.drill(K, at(2 * HOUR), {
            mistakes: 2,
            revealed: 0,
            missed: [BC4, OO],
            played: [E4, NF3, BC4, OO],
        });
        return [at(2 * HOUR)];
    });

    sequence("trouble: two clean passes resolve a spot and leave a tombstone", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [BC4], played: [E4, NF3, BC4] });
        b.drill(K, at(DAY), { ...CLEAN, played: [E4, NF3, BC4] });
        b.drill(K, at(2 * DAY), { ...CLEAN, played: [E4, NF3, BC4] });
        return [at(2 * DAY)];
    });

    sequence("trouble: a miss after one clean pass restarts the streak", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [BC4], played: [BC4] });
        b.drill(K, at(DAY), { ...CLEAN, played: [BC4] });
        b.drill(K, at(2 * DAY), { mistakes: 1, revealed: 0, missed: [BC4], played: [BC4] });
        b.drill(K, at(3 * DAY), { ...CLEAN, played: [BC4] });
        return [at(3 * DAY)];
    });

    sequence("trouble: a clean drill that passes no spot keeps trouble as it was", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [OO], played: [OO] });
        b.drill(K, at(DAY), { ...CLEAN, played: [E4, NF3] });
        b.drill(K, at(2 * DAY), CLEAN);
        return [at(2 * DAY)];
    });

    sequence(
        "trouble: a stale spot restarts on a miss and is dropped on a clean pass",
        EMPTY,
        (b) => {
            b.drill(K, at(), {
                mistakes: 2,
                revealed: 0,
                missed: [NF3, BC4],
                played: [NF3, BC4],
            });
            b.drill(K, at(HOUR), { mistakes: 1, revealed: 0, missed: [NF3], played: [NF3] });
            // The lesson changed: ply 2 is now Nc3 and ply 4 is now d4.
            b.drill(K, at(DAY), {
                mistakes: 1,
                revealed: 0,
                missed: [{ ply: 2, uci: "b1c3", san: "Nc3" }],
                played: [
                    { ply: 2, uci: "b1c3", san: "Nc3" },
                    { ply: 4, uci: "d2d4", san: "d4" },
                ],
            });
            return [at(DAY)];
        },
    );

    sequence(
        "trouble: bad refs are ignored, a ply counts once per run, a missed ply isn't clean",
        EMPTY,
        (b) => {
            b.drill(K, at(), {
                mistakes: 3,
                revealed: 0,
                missed: [
                    NF3,
                    NF3,
                    { ply: -1, uci: "a2a3", san: "a3" },
                    { ply: 8, uci: "", san: "" },
                    { ply: 6, uci: "e1g1", san: "" },
                ],
                played: [NF3, NF3, OO],
            });
            b.drill(K, at(DAY), { ...CLEAN, played: [OO, OO, OO] });
            return [at(DAY)];
        },
    );

    sequence("practice: misses and clean passes update spots, never the card", EMPTY, (b) => {
        b.learned(K, at());
        b.drill(K, at(MIN), { mistakes: 2, revealed: 0, missed: [NF3, BC4], played: [NF3, BC4] });
        b.practice(K, at(2 * MIN), { missed: [], played: [NF3, BC4] });
        b.practice(K, at(3 * MIN), { missed: [BC4], played: [NF3, BC4] });
        b.practice(K, at(4 * MIN), { missed: [], played: [NF3] });
        return [at(4 * MIN), b.due(K)];
    });

    sequence("practice: nothing to update leaves the state as it was", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.practice(K, at(MIN), { missed: [], played: [E4, NF3] });
        b.practice(K2, at(MIN), { missed: [], played: [E4] });
        return [at(MIN)];
    });

    sequence("practice: a miss on an untouched line starts it with only trouble", EMPTY, (b) => {
        b.practice(K, at(), { missed: [OO], played: [OO] });
        return [at()];
    });

    sequence("dropTrouble: one spot, then the last (tombstone), then none", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 2, revealed: 0, missed: [NF3, BC4], played: [NF3, BC4] });
        b.dropTrouble(K, 4, at(HOUR));
        b.dropTrouble(K, 4, at(2 * HOUR));
        b.dropTrouble(K, 2, at(3 * HOUR));
        b.dropTrouble(K, 2, at(4 * HOUR));
        b.dropTrouble(K2, 0, at(4 * HOUR));
        return [at(4 * HOUR)];
    });

    sequence("trouble spots across lines: most missed, then latest, key, ply", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 2, revealed: 0, missed: [E4, NF3], played: [E4, NF3] });
        b.drill(K2, at(), { mistakes: 1, revealed: 0, missed: [E4], played: [E4] });
        b.drill(K3, at(HOUR), { mistakes: 1, revealed: 0, missed: [BC4], played: [BC4] });
        b.practice(K2, at(2 * HOUR), { missed: [E4], played: [E4] });
        // Same misses and time as italian-game/main's spots: the key breaks the tie.
        b.drill("italian-game/fried-liver", at(), { mistakes: 1, revealed: 0, missed: [OO] });
        return [at(2 * HOUR)];
    });

    // Stars and the last opening.
    sequence("repertoire: star, unstar (tombstone), star again", EMPTY, (b) => {
        b.repertoire("italian-game", true, at());
        b.repertoire("caro-kann-defense", true, at(MIN));
        b.repertoire("italian-game", false, at(DAY));
        b.repertoire("ruy-lopez", false, at(DAY));
        b.repertoire("caro-kann-defense", false, at(2 * DAY));
        b.repertoire("caro-kann-defense", true, at(3 * DAY));
        return [];
    });

    sequence("opened: the latest opening is remembered, lines untouched", EMPTY, (b) => {
        b.learned(K, at());
        b.opened("italian-game", at());
        b.opened("caro-kann-defense", at(DAY));
        return [at(DAY)];
    });

    // "Your games": the linked account, and holes from games added as trouble spots.
    {
        const spot = (key: string, m: MoveRef): HoleSpot => ({ key, ...m });
        sequence(
            "chesscom: link (trimmed), the same name in another case keeps through, another resets",
            EMPTY,
            (b) => {
                b.learned(K, at());
                b.chesscom("  Learner ", at());
                b.gameHoles([spot(K, NF3)], iso(DAY), at(HOUR));
                b.chesscom("LEARNER", at(2 * HOUR));
                b.gameHoles([], iso(-DAY), at(3 * HOUR)); // an older through is ignored
                b.chesscom("someone-else", at(4 * HOUR));
                b.gameHoles([], iso(2 * DAY), at(5 * HOUR));
                b.chesscom(null, at(6 * HOUR)); // unlink: through and the spots stay
                b.chesscom("someone-else", at(7 * HOUR));
                b.chesscom("   ", at(8 * HOUR)); // blank unlinks
                return [at(8 * HOUR)];
            },
        );
        sequence(
            "chesscom: an unlink keeps through; relinking the same name (any case) keeps it",
            EMPTY,
            (b) => {
                b.learned(K, at());
                b.chesscom("Learner", at());
                b.gameHoles([spot(K, NF3)], iso(DAY), at(HOUR));
                b.chesscom(null, at(2 * HOUR));
                b.chesscom(" learner", at(3 * HOUR));
                return [at(3 * HOUR)];
            },
        );
        sequence("chesscom: unlinked, it remembers the last name and keeps through", EMPTY, (b) => {
            b.chesscom("Learner", at());
            b.gameHoles([], iso(DAY), at(HOUR));
            b.chesscom(null, at(2 * HOUR));
            b.chesscom(null, at(3 * HOUR));
            return [at(3 * HOUR)];
        });
        sequence("chesscom: relinking another name after an unlink resets through", EMPTY, (b) => {
            b.chesscom("Learner", at());
            b.gameHoles([], iso(DAY), at(HOUR));
            b.chesscom(null, at(2 * HOUR));
            b.chesscom("someone-else", at(3 * HOUR));
            return [at(3 * HOUR)];
        });
        sequence(
            "gameHoles: an older through never moves it back, with or without spots",
            EMPTY,
            (b) => {
                b.learned(K, at());
                b.chesscom("learner", at());
                b.gameHoles([], iso(2 * DAY), at(MIN));
                b.gameHoles([], iso(DAY), at(2 * MIN)); // changes nothing
                b.gameHoles([spot(K, NF3)], iso(DAY), at(3 * MIN)); // the spot still counts
                return [at(3 * MIN)];
            },
        );
        sequence(
            "gameHoles: only lines learned or drilled, or in a starred opening, get spots",
            EMPTY,
            (b) => {
                b.chesscom("learner", at());
                b.repertoire("vienna-game", true, at());
                b.repertoire("ruy-lopez", true, at());
                b.repertoire("ruy-lopez", false, at(MIN)); // unstarred: a tombstone
                b.practice("scotch-game/main", at(MIN), { missed: [E4], played: [E4] });
                b.learned(K, at(MIN));
                b.drill(K3, at(MIN), CLEAN);
                b.gameHoles(
                    [
                        spot(K, NF3),
                        spot(K3, BC4),
                        spot("vienna-game/main", E4),
                        spot("ruy-lopez/main", NF3),
                        spot("scotch-game/main", NF3),
                        spot("london-system/main", E4),
                        spot("italian-game", E4),
                    ],
                    iso(DAY),
                    at(2 * MIN),
                );
                b.gameHoles([spot("london-system/main", E4)], iso(2 * DAY), at(3 * MIN));
                return [at(3 * MIN)];
            },
        );
        {
            // A drilled line whose learnedAt is null (storage and rows allow it): the card alone
            // makes it studied.
            const drilled = p.withDrill(EMPTY, K3, CLEAN, at(-DAY)).lines[K3]!;
            const start: ProgressState = {
                version: 1,
                lines: { [K3]: { ...drilled, learnedAt: null } },
            };
            sequence("gameHoles: a line with a card but no learnedAt is studied", start, (b) => {
                b.chesscom("learner", at());
                b.gameHoles([spot(K3, BC4), spot(K, NF3)], iso(DAY), at(MIN));
                return [at(MIN)];
            });
        }
        sequence(
            "gameHoles: an empty learnedAt (storage keeps it as stored) is not studied",
            { version: 1, lines: { [K]: { learnedAt: "", card: null, lastDrill: null } } },
            (b) => {
                b.chesscom("learner", at());
                b.gameHoles([spot(K, NF3)], iso(DAY), at(MIN));
                return [at(MIN)];
            },
        );
        sequence(
            "gameHoles: each spot is one miss, a repeated spot counts twice, nothing without a link",
            EMPTY,
            (b) => {
                b.gameHoles([spot(K, NF3)], iso(DAY), at()); // not linked: ignored
                b.drill(K, at(MIN), { mistakes: 1, revealed: 0, missed: [BC4], played: [BC4] });
                b.chesscom("learner", at(2 * MIN));
                b.gameHoles(
                    [spot(K, NF3), spot(K, NF3), spot(K, BC4), spot(K2, E4)],
                    iso(DAY),
                    at(3 * MIN),
                );
                b.drill(K, at(DAY), { ...CLEAN, played: [E4, NF3, BC4] }); // a clean pass counts
                b.gameHoles([spot(K, OO)], iso(2 * DAY), at(2 * DAY));
                return [at(2 * DAY), b.due(K)];
            },
        );
        sequence(
            "gameHoles: a spot whose move changed starts over; bad spots are ignored",
            EMPTY,
            (b) => {
                b.learned(K, at());
                b.chesscom("learner", at());
                b.gameHoles([spot(K, NF3), spot(K, NF3)], iso(DAY), at(MIN));
                b.gameHoles(
                    [
                        spot(K, { ply: 2, uci: "b1c3", san: "Nc3" }),
                        spot(K, { ply: -1, uci: "a2a3", san: "a3" }),
                        spot(K, { ply: 4, uci: "", san: "" }),
                    ],
                    iso(DAY),
                    at(2 * MIN),
                );
                return [at(2 * MIN)];
            },
        );
    }

    // Several lines due at once: most overdue first.
    sequence(
        "several lines: due queue most overdue first, statuses",
        EMPTY,
        (b) => {
            b.drill(K, at(), { mistakes: 2, revealed: 0 });
            b.drill(K2, at(MIN), { mistakes: 2, revealed: 0 });
            b.drill(K3, at(2 * MIN), CLEAN);
            for (let i = 0; i < 3; i++) b.drill(K3, b.due(K3), CLEAN);
            b.learned("vienna-game/main", at(DAY));
            return [at(5 * MIN), at(30 * MIN), b.due(K3), at(365 * DAY)];
        },
        ["never/drilled"],
    );

    {
        // Ops keep what they don't touch: start from a state that has everything.
        let start = p.withDrill(EMPTY, K3, { mistakes: 1, revealed: 0, missed: [E4] }, at(-DAY));
        start = p.withRepertoire(start, "caro-kann-defense", true, at(-DAY));
        start = p.withRepertoire(start, "london-system", false, at(-DAY));
        start = p.withOpened(start, "caro-kann-defense", at(-DAY));
        sequence("ops on a full start state keep the rest of it", start, (b) => {
            b.drill(K, at(), CLEAN);
            b.learned(K2, at(MIN));
            b.practice(K3, at(2 * MIN), { missed: [], played: [E4] });
            b.repertoire("italian-game", true, at(3 * MIN));
            return [at(3 * MIN), b.due(K3)];
        });
    }

    // --- Grades -----------------------------------------------------------------------------
    for (const [mistakes, revealed] of [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
        [0, 1],
        [1, 1],
        [0, 3],
        [7, 2],
    ] as const) {
        cases.push({
            name: `grade: ${mistakes} mistakes, ${revealed} revealed`,
            kind: "grade",
            mistakes,
            revealed,
            expect: p.gradeFor(mistakes, revealed),
        });
    }

    // --- Merges -----------------------------------------------------------------------------
    const merge = (name: string, local: ProgressState, remote: ProgressState) =>
        cases.push({
            name,
            kind: "merge",
            local: canon(local),
            remote: canon(remote),
            expect: canon(p.mergeProgress(local, remote)),
        });
    const drilled = (s: ProgressState, key: string, now: Date, r: DrillResult = CLEAN) =>
        p.withDrill(s, key, r, now);
    const early = drilled(p.withLearned(EMPTY, K, at()), K, at(HOUR));
    const late = drilled(early, K, at(3 * DAY), { mistakes: 2, revealed: 0 });

    merge("merge: both empty", EMPTY, EMPTY);
    merge(
        "merge: lines on only one side are kept, both ways",
        early,
        p.withLearned(EMPTY, K2, at()),
    );
    merge("merge: the remote's later drill sets the schedule", early, late);
    merge("merge: the local later drill sets the schedule", late, early);
    merge(
        "merge: equal drill times keep the local schedule",
        drilled(EMPTY, K, at(DAY), CLEAN),
        drilled(EMPTY, K, at(DAY), { mistakes: 1, revealed: 0 }),
    );
    merge(
        "merge: drilled beats never drilled; learnedAt is the earliest",
        p.withLearned(EMPTY, K, at(-5 * DAY)),
        drilled(EMPTY, K, at(DAY)),
    );
    merge(
        "merge: learned on one side only stays learned",
        { version: 1, lines: { [K]: { learnedAt: null, card: null, lastDrill: null } } },
        p.withLearned(EMPTY, K, at(2 * DAY)),
    );
    {
        const spotOld = drilled(EMPTY, K, at(), { mistakes: 1, revealed: 0, missed: [NF3] });
        const spotNew = p.withPractice(spotOld, K, { missed: [BC4], played: [NF3, BC4] }, at(DAY));
        const resolved = p.withPractice(
            p.withPractice(spotOld, K, { missed: [], played: [NF3] }, at(DAY)),
            K,
            { missed: [], played: [NF3] },
            at(2 * DAY),
        );
        merge("merge: the later trouble.at wins whole (remote)", spotOld, spotNew);
        merge("merge: the later trouble.at wins whole (local)", spotNew, spotOld);
        merge("merge: a tombstone beats an older spot", spotOld, resolved);
        merge("merge: an older spot loses to a tombstone", resolved, spotOld);
        merge("merge: trouble on one side only is kept", drilled(EMPTY, K, at(5 * DAY)), spotOld);
        // The schedule and the trouble can come from different sides.
        merge(
            "merge: schedule from one side, trouble from the other",
            drilled(spotNew, K, at(10 * DAY)),
            p.withPractice(
                drilled(spotOld, K, at(4 * DAY)),
                K,
                { missed: [OO], played: [OO] },
                at(20 * DAY),
            ),
        );
        const tie = (m: MoveRef) =>
            p.withPractice(early, K, { missed: [m], played: [m] }, at(2 * DAY));
        merge("merge: equal trouble.at keeps the local trouble", tie(E4), tie(OO));
    }
    {
        const r = (s: ProgressState, slug: string, on: boolean, ms: number) =>
            p.withRepertoire(s, slug, on, at(ms));
        merge(
            "merge: repertoire, the later mark wins per opening; tombstones kept",
            r(r(r(EMPTY, "italian-game", false, 2 * DAY), "ruy-lopez", true, 0), "london", true, 0),
            r(r(r(EMPTY, "italian-game", true, DAY), "ruy-lopez", false, DAY), "vienna", false, 0),
        );
        merge(
            "merge: repertoire, equal times keep the local mark",
            r(EMPTY, "italian-game", false, DAY),
            r(EMPTY, "italian-game", true, DAY),
        );
        merge("merge: repertoire on one side only", EMPTY, r(EMPTY, "vienna", true, DAY));
    }
    {
        const o = (slug: string, ms: number) => p.withOpened(EMPTY, slug, at(ms));
        merge("merge: the later lastOpened wins (remote)", o("italian-game", 0), o("vienna", DAY));
        merge("merge: the later lastOpened wins (local)", o("vienna", DAY), o("italian-game", 0));
        merge("merge: equal lastOpened keeps local", o("vienna", DAY), o("italian-game", DAY));
        merge("merge: lastOpened on one side only", EMPTY, o("italian-game", 0));
    }

    {
        const link = (s: ProgressState, name: string | null, ms: number, through: number | null) =>
            p.withGameHoles(
                p.withChessCom(s, name, at(ms)),
                [],
                through === null ? "" : iso(through),
                at(ms),
            );
        merge(
            "merge: chesscom, the same account: the later at wins, with the later through (remote)",
            link(EMPTY, "learner", 0, 5 * DAY),
            link(EMPTY, "Learner", DAY, 2 * DAY),
        );
        merge(
            "merge: chesscom, the same account: the later at wins, with the later through (local)",
            link(EMPTY, "Learner", DAY, 2 * DAY),
            link(EMPTY, "learner", 0, 5 * DAY),
        );
        merge(
            "merge: chesscom, two accounts: the later at wins with its own through (remote)",
            link(EMPTY, "learner", 0, 5 * DAY),
            link(EMPTY, "learner-2", DAY, 2 * DAY),
        );
        merge(
            "merge: chesscom, two accounts: the later at wins with its own through (local)",
            link(EMPTY, "learner-2", DAY, null),
            link(EMPTY, "learner", 0, 5 * DAY),
        );
        merge(
            "merge: chesscom, a later unlink of the same account keeps the later through",
            link(EMPTY, "learner", 0, 5 * DAY),
            p.withChessCom(link(EMPTY, "learner", 0, DAY), null, at(DAY)),
        );
        merge(
            "merge: chesscom, a later unlink of another account keeps its own through",
            link(EMPTY, "learner", 0, 5 * DAY),
            p.withChessCom(link(EMPTY, "learner-2", 0, DAY), null, at(DAY)),
        );
        merge(
            "merge: chesscom, a later unlink beats an older link",
            link(EMPTY, "learner", 0, DAY),
            link(EMPTY, null, DAY, null),
        );
        merge(
            "merge: chesscom, equal at keeps local; no through on either side",
            link(EMPTY, "learner", DAY, null),
            link(EMPTY, "other", DAY, null),
        );
        merge("merge: chesscom on one side only", link(EMPTY, "learner", 0, DAY), early);
    }

    // --- Parse ------------------------------------------------------------------------------
    const parse = (name: string, raw: string | null) =>
        cases.push({ name, kind: "parse", raw, expect: canon(p.parse(raw)) });
    const card = late.lines[K]!.card!;
    const good = late.lines[K]!;
    const J = (v: unknown) => JSON.stringify(v);

    parse("parse: null starts empty", null);
    parse("parse: an empty string starts empty", "");
    parse("parse: junk JSON starts empty", "{not json");
    parse("parse: JSON null starts empty", "null");
    parse("parse: a JSON number starts empty", "7");
    parse("parse: a JSON array starts empty", "[1,2]");
    parse("parse: an unknown version starts empty", J({ version: 2, lines: { [K]: good } }));
    parse("parse: a string version starts empty", J({ version: "1", lines: { [K]: good } }));
    parse("parse: missing lines starts empty", J({ version: 1 }));
    parse("parse: lines that aren't an object start empty", J({ version: 1, lines: "x" }));
    parse("parse: a full state round-trips", J(p.withOpened(late, "italian-game", at(DAY))));
    parse(
        "parse: unknown top-level fields are dropped",
        J({ version: 1, lines: { [K]: good }, theme: "dark", extra: { a: 1 } }),
    );
    parse(
        "parse: junk line values are dropped, good lines kept",
        J({
            version: 1,
            lines: { [K]: good, "a/null": null, "b/num": 7, "c/arr": [], "d/s": "x" },
        }),
    );
    parse(
        "parse: a line's other fields are kept as stored (old elapsed_days, missing keys)",
        J({
            version: 1,
            lines: {
                [K]: { ...good, card: { ...card, elapsed_days: 3 } },
                [K2]: { learnedAt: iso() },
                [K3]: {},
            },
        }),
    );
    parse(
        "parse: lastOpened kept when slug and at are strings (at isn't checked as a date)",
        J({ version: 1, lines: {}, lastOpened: { slug: "vienna", at: "not a date", x: 1 } }),
    );
    for (const [label, lastOpened] of [
        ["a number slug", { slug: 7, at: iso() }],
        ["no at", { slug: "vienna" }],
        ["null", null],
        ["a string", "vienna"],
    ] as const)
        parse(`parse: a malformed lastOpened (${label}) is dropped`, J({ ...EMPTY, lastOpened }));
    parse(
        "parse: malformed repertoire marks are dropped, good ones (and tombstones) kept",
        J({
            version: 1,
            lines: {},
            repertoire: {
                "italian-game": { on: true, at: iso() },
                "ruy-lopez": { on: false, at: iso(DAY) },
                "": { on: true, at: iso() },
                "on-string": { on: "true", at: iso() },
                "at-number": { on: true, at: 5 },
                "no-at": { on: true },
                "is-null": null,
                extra: { on: true, at: iso(), note: "x" },
            },
        }),
    );
    for (const [label, repertoire] of [
        ["an array", [{ on: true, at: iso() }]],
        ["a string", "italian-game"],
        ["empty", {}],
        ["all malformed", { a: { on: 1, at: iso() } }],
    ] as const)
        parse(`parse: repertoire ${label} is left out`, J({ ...EMPTY, repertoire }));
    {
        const mark = { uci: "g1f3", san: "Nf3", misses: 2, clean: 1, at: iso(HOUR) };
        parse(
            "parse: malformed trouble spots are dropped one by one; good ones kept",
            J({
                version: 1,
                lines: {
                    [K]: {
                        ...good,
                        trouble: {
                            at: iso(HOUR),
                            spots: {
                                "2": mark,
                                "4": { ...mark, uci: "f1c4", san: "Bc4", misses: 1, clean: 0 },
                                "6": { ...mark, at: "2026-03-01T10:00:00Z" },
                                x: mark,
                                "-1": mark,
                                "1.5": mark,
                                "8": { ...mark, misses: 0 },
                                "10": { ...mark, misses: 1.5 },
                                "12": { ...mark, clean: 2 },
                                "14": { ...mark, clean: -1 },
                                "16": { ...mark, uci: "" },
                                "18": { ...mark, san: "" },
                                "20": { uci: "e1g1", misses: 1, clean: 0, at: iso() },
                                "22": { ...mark, at: "nope" },
                                "24": { ...mark, misses: "2" },
                                "26": null,
                            },
                        },
                    },
                },
            }),
        );
        parse(
            "parse: an empty spots object is kept (a tombstone)",
            J({ version: 1, lines: { [K]: { ...good, trouble: { at: iso(DAY), spots: {} } } } }),
        );
        parse(
            "parse: a trouble with every spot malformed keeps its at, spots empty",
            J({
                version: 1,
                lines: {
                    [K]: {
                        ...good,
                        trouble: { at: iso(DAY), spots: { "2": { ...mark, misses: 0 } } },
                    },
                },
            }),
        );
        for (const [label, trouble] of [
            ["null", null],
            ["an array", [mark]],
            ["a non-date at", { at: "nope", spots: { "2": mark } }],
            ["a missing at", { spots: { "2": mark } }],
            ["spots an array", { at: iso(), spots: [mark] }],
            ["spots missing", { at: iso() }],
            ["spots null", { at: iso(), spots: null }],
        ] as const)
            parse(
                `parse: a malformed trouble (${label}) is dropped, the line kept`,
                J({ version: 1, lines: { [K]: { ...good, trouble } } }),
            );
    }

    {
        const link = { username: "learner", at: iso(), through: iso(DAY) };
        parse(
            "parse: a chesscom link round-trips; the username is trimmed",
            J({ ...EMPTY, chesscom: { ...link, username: "  learner  ", extra: 1 } }),
        );
        parse(
            "parse: a chesscom link with a blank username reads as unlinked; through may be absent",
            J({ ...EMPTY, chesscom: { username: "   ", at: iso() } }),
        );
        parse(
            "parse: an unlinked chesscom keeps its trimmed last name; a linked one's last is its name",
            J({
                ...EMPTY,
                chesscom: { username: null, at: iso(), through: iso(DAY), last: " Learner " },
            }),
        );
        parse(
            "parse: a linked chesscom's last is its username, whatever is stored",
            J({ ...EMPTY, chesscom: { ...link, last: "someone-else" } }),
        );
        for (const [label, chesscom] of [
            ["null", null],
            ["a string", "learner"],
            ["an array", [link]],
            ["a number username", { ...link, username: 7 }],
            ["no username", { at: iso(), through: null }],
            ["no at", { username: "learner", through: null }],
            ["a non-date at", { ...link, at: "today" }],
            ["a non-date through", { ...link, through: "never" }],
            ["a number last", { ...link, last: 3 }],
        ] as const)
            parse(`parse: a malformed chesscom (${label}) is dropped`, J({ ...EMPTY, chesscom }));
    }

    // --- Rows -------------------------------------------------------------------------------
    const byKey = (a: { line_key: string }, b: { line_key: string }) =>
        a.line_key < b.line_key ? -1 : a.line_key > b.line_key ? 1 : 0;
    function rows(
        name: string,
        state: ProgressState,
        lastOpened: unknown,
        repertoire: unknown,
        chesscom: unknown = null,
    ) {
        const rs = Object.entries(state.lines)
            .map(([k, l]) => p.toRow(k, l))
            .sort(byKey);
        cases.push({
            name,
            kind: "rows",
            state: canon(state),
            rows: canon(rs),
            lastOpened: canon(lastOpened ?? null),
            repertoire: canon(repertoire ?? null),
            chesscom: canon(chesscom ?? null),
        });
    }
    {
        let s = p.withDrill(
            p.withLearned(EMPTY, K, at()),
            K,
            { mistakes: 1, revealed: 0, missed: [NF3] },
            at(HOUR),
        );
        s = p.withLearned(s, K2, at(DAY));
        s = p.withPractice(
            p.withPractice(
                p.withDrill(s, K3, { mistakes: 1, revealed: 0, missed: [E4] }, at(DAY)),
                K3,
                { missed: [], played: [E4] },
                at(2 * DAY),
            ),
            K3,
            { missed: [], played: [E4] },
            at(3 * DAY),
        );
        s = p.withOpened(s, "italian-game", at(3 * DAY));
        s = p.withRepertoire(
            p.withRepertoire(s, "italian-game", true, at()),
            "vienna",
            false,
            at(),
        );
        rows(
            "rows: lines with a card, learned only, and a tombstone",
            s,
            s.lastOpened,
            s.repertoire,
        );
        rows("rows: no lines, no lastOpened, no repertoire", EMPTY, null, null);
        const linked = p.withGameHoles(
            p.withChessCom(p.withLearned(EMPTY, K, at()), "learner", at()),
            [{ key: K, ...NF3 }],
            iso(DAY),
            at(HOUR),
        );
        rows("rows: a chesscom link and a hole from a game", linked, null, null, linked.chesscom);
        rows(
            "rows: trouble only (practised, never drilled)",
            p.withPractice(EMPTY, K, { missed: [OO], played: [OO] }, at()),
            null,
            null,
        );
    }

    // --- fromRows: malformed rows, one way ---------------------------------------------------
    const fromRows = (
        name: string,
        rs: unknown[],
        lastOpened: unknown,
        repertoire: unknown,
        chesscom: unknown = null,
    ) =>
        cases.push({
            name,
            kind: "fromRows",
            rows: canon(rs),
            lastOpened: canon(lastOpened ?? null),
            repertoire: canon(repertoire ?? null),
            chesscom: canon(chesscom ?? null),
            expect: canon(p.fromRows(rs, lastOpened, repertoire, chesscom)),
        });
    {
        const row = p.toRow(K, good);
        const mark = { uci: "g1f3", san: "Nf3", misses: 1, clean: 0, at: iso() };
        fromRows(
            "fromRows: card and last drill are kept only together, and only with ISO dates",
            [
                { ...row, line_key: "a/both" },
                { ...row, line_key: "b/no-drill", last_drill: null },
                { ...row, line_key: "c/no-card", card: null },
                { ...row, line_key: "d/bad-due", card: { ...card, due: "never" } },
                { ...row, line_key: "e/bad-drill-at", last_drill: { ...row.last_drill!, at: "x" } },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: an empty line_key is skipped; a repeated key keeps the last row",
            [
                { ...row, line_key: "" },
                { ...row, line_key: K, learned_at: iso(-DAY) },
                { ...row, line_key: K, learned_at: iso(-2 * DAY) },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: a non-date learned_at becomes null",
            [
                { ...row, line_key: K, learned_at: "yesterday" },
                { ...row, line_key: K2, learned_at: "" },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: malformed trouble is dropped, malformed spots one by one",
            [
                { ...row, line_key: "a/bad-at", trouble: { at: "nope", spots: { "2": mark } } },
                {
                    ...row,
                    line_key: "b/spots",
                    trouble: {
                        at: iso(),
                        spots: { "2": mark, "4": { ...mark, clean: 2 }, x: mark },
                    },
                },
                { ...row, line_key: "c/tomb", trouble: { at: iso(), spots: {} } },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: a lastOpened with a non-date at is dropped (unlike parse)",
            [],
            { slug: "vienna", at: "not a date" },
            null,
        );
        fromRows(
            "fromRows: a good lastOpened and repertoire are kept; bad marks dropped",
            [],
            { slug: "vienna", at: iso(DAY) },
            {
                vienna: { on: true, at: iso() },
                "ruy-lopez": { on: false, at: iso(DAY) },
                "": { on: true, at: iso() },
            },
        );
        fromRows("fromRows: an all-off repertoire stays (tombstones)", [], null, {
            vienna: { on: false, at: iso() },
        });
        fromRows("fromRows: a chesscom link is kept, the username trimmed", [], null, null, {
            username: " learner ",
            at: iso(),
            through: null,
        });
        fromRows("fromRows: a malformed chesscom link is dropped", [], null, null, {
            username: "learner",
            at: iso(),
            through: "never",
        });
    }

    // --- Repertoire drill (lib/repertoire-drill.ts) -----------------------------------------
    // lineWeight: how likely a line is to be picked, from its status and last drill.
    const weight = (name: string, state: ProgressState, key: string, now: Date) =>
        cases.push({
            name,
            kind: "repertoire",
            fn: "lineWeight",
            state: canon(state),
            key,
            at: now.toISOString(),
            expect: lineWeight(state, key, now),
        });
    // pickLine: `rand` returns the listed values in order; `expect` is the picked key.
    const pick = (
        name: string,
        state: ProgressState,
        keys: string[],
        now: Date,
        rands: number[],
        avoid: string | null,
    ) => {
        let i = 0;
        const rand = () => {
            const r = rands[i++];
            if (r === undefined) throw new Error(`${name}: rand called too often`);
            return r;
        };
        const got = pickLine(
            keys.map((key) => ({ key })),
            state,
            now,
            rand,
            avoid ?? undefined,
        );
        cases.push({
            name,
            kind: "repertoire",
            fn: "pickLine",
            state: canon(state),
            keys,
            at: now.toISOString(),
            rand: rands,
            avoid,
            expect: got?.key ?? null,
        });
    };
    // continuation: lines as UCI moves; `expect` is the index of the continuing line.
    const cont = (name: string, lines: string[][], played: string[], uci: string) => {
        // Only each step's uci is read.
        const cands: { index: number; line: Pick<Line, "steps"> }[] = lines.map((moves, index) => ({
            index,
            line: { steps: moves.map((uci) => ({ uci }) as Line["steps"][number]) },
        }));
        cases.push({
            name,
            kind: "repertoire",
            fn: "continuation",
            lines,
            played,
            uci,
            expect: continuation(cands, played, uci)?.index ?? null,
        });
    };
    {
        const clean = drilled(EMPTY, K, at());
        const hard = drilled(EMPTY, K, at(), { mistakes: 1, revealed: 0 });
        const shown = drilled(EMPTY, K, at(), { mistakes: 0, revealed: 1 });
        const dueOf = (s: ProgressState) => new Date(s.lines[K]!.card!.due);
        weight("lineWeight: a line never touched is new", EMPTY, K, at());
        weight(
            "lineWeight: learned but never drilled is new",
            p.withLearned(EMPTY, K, at()),
            K,
            at(HOUR),
        );
        weight("lineWeight: clean, before it's due", clean, K, before(dueOf(clean)));
        weight("lineWeight: clean, the moment it's due", clean, K, dueOf(clean));
        weight("lineWeight: clean, long overdue", clean, K, at(60 * DAY));
        weight("lineWeight: a mistake last time, scheduled", hard, K, before(dueOf(hard)));
        weight("lineWeight: a mistake last time, due", hard, K, at(60 * DAY));
        weight("lineWeight: a shown move last time, scheduled", shown, K, before(dueOf(shown)));
        weight("lineWeight: a shown move last time, due", shown, K, at(60 * DAY));
        weight(
            "lineWeight: a last drill with no card (new, shaky)",
            {
                version: 1,
                lines: {
                    [K]: {
                        learnedAt: null,
                        card: null,
                        lastDrill: { at: iso(), mistakes: 2, revealed: 0 },
                    },
                },
            },
            K,
            at(),
        );
        weight(
            "lineWeight: practice alone doesn't make a line shaky",
            p.withPractice(EMPTY, K, { missed: [OO], played: [OO] }, at()),
            K,
            at(HOUR),
        );

        // K due (4), K2 new (2), K3 scheduled (1): 7 in all.
        const now = at(30 * DAY);
        const pool = drilled(drilled(EMPTY, K, at()), K3, now);
        const keys = [K, K2, K3];
        for (const r of [0, 0.3, 0.5, 4 / 7, 0.6, 6 / 7, 0.99]) {
            pick(`pickLine: rand ${r}`, pool, keys, now, [r], null);
        }
        for (const r of [0, 0.5, 2 / 3, 0.7, 0.99]) {
            pick(`pickLine: rand ${r}, avoiding the due line`, pool, keys, now, [r], K);
        }
        pick("pickLine: avoiding a key that isn't a candidate", pool, keys, now, [0.99], "x/y");
        pick(
            "pickLine: a single candidate is picked even when avoided",
            pool,
            [K2],
            now,
            [0.5],
            K2,
        );
        pick("pickLine: two candidates, one avoided", pool, [K, K3], now, [0], K);
        pick("pickLine: no candidates", pool, [], now, [], null);
        pick("pickLine: no candidates, with an avoid key", pool, [], now, [], K);
        // Both scheduled: K2 shaky (3), K3 clean (1). 0.6 of 4 lands on K2; of 2 it wouldn't.
        const shaky = drilled(drilled(EMPTY, K3, now), K2, now, { mistakes: 1, revealed: 0 });
        pick("pickLine: a shaky line weighs more", shaky, [K2, K3], now, [0.6], null);

        const italian = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"];
        const ruy = ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"];
        const sicilian = ["e2e4", "c7c5", "g1f3"];
        const qgd = ["d2d4", "d7d5"];
        const lines = [italian, ruy, sicilian, qgd];
        cont("continuation: the first move of the first matching line", lines, [], "e2e4");
        cont("continuation: a first move only a later line plays", lines, [], "d2d4");
        cont(
            "continuation: the move picks between lines sharing a start",
            lines,
            italian.slice(0, 4),
            "f1b5",
        );
        cont("continuation: the same start, the other move", lines, italian.slice(0, 4), "f1c4");
        cont("continuation: switching to another line", lines, ["e2e4", "c7c5"], "g1f3");
        cont("continuation: no line plays the move", lines, ["e2e4", "e7e5"], "d2d4");
        cont("continuation: the played moves match no line", lines, ["e2e4", "e7e6"], "g1f3");
        cont("continuation: past the end of every line", lines, qgd, "c2c4");
        cont("continuation: past the end of the italian", lines, italian, "e1g1");
        cont("continuation: no lines", [], [], "e2e4");
    }

    // --- Your games (lib/game-insights.ts) ----------------------------------------------------
    for (const { name, pgn } of [
        ...SAMPLE_PGNS,
        { name: "compact numbering and an unfinished result", pgn: "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 *" },
        {
            name: "nested variations and a draw",
            pgn: "1. d4 (1. e4 e5 (1... c5 2. Nf3) 2. Nf3) 1... Nf6 2. c4 1/2-1/2",
        },
        {
            name: "an escape line, a tag with an escaped quote, ; comments and annotations",
            pgn: '%evaluated\n[Event "a \\"]\\" b"]\n\n1. e4 ; best by test\ne5 2. Nf3!! Nc6?? 3. Bc4!? Nf6?! 4. O-O-O+ *',
        },
        {
            name: "a bare ellipsis and move numbers stuck to moves",
            pgn: "1. e4 ... e5 2.Nf3 2...Nc6 0-1",
        },
        { name: "headers only", pgn: '[Event "Live Chess"]\n[Result "*"]\n\n*' },
        { name: "empty", pgn: "" },
    ])
        cases.push({ name: `movetext: ${name}`, kind: "movetext", pgn, expect: g.movetext(pgn) });

    for (const code of [
        "win",
        "agreed",
        "repetition",
        "stalemate",
        "insufficient",
        "50move",
        "timevsinsufficient",
        "checkmated",
        "resigned",
        "timeout",
        "abandoned",
        "lose",
        "",
    ])
        cases.push({
            name: `resultOf: ${code || "(empty)"}`,
            kind: "resultOf",
            code,
            expect: g.resultOf(code),
        });

    const book = SAMPLE_BOOK;
    const verdict = (name: string, game: GameInput, b: BookLine[] = book) =>
        cases.push({
            name: `verdict: ${name}`,
            kind: "verdict",
            book: canon(b),
            game: canon(game),
            expect: canon(g.verdict(game, b)),
        });
    {
        const v = (color: Color, moves: string, result: GameResult = "loss") =>
            sampleGame("https://example.test/game/v", iso(), color, result, moves);
        verdict("as the other colour: not ours", v("black", "e4 e5 Nf3 Nc6 Bc4 Bc5"));
        verdict("short of every familyPly: not ours", v("white", "e4 e5 Nf3 Nc6 Nc3 Nf6"));
        verdict("no moves: not ours", v("white", ""));
        verdict(
            "exactly familyPly, then the opponent leaves; a three-way tie takes the first line",
            v("white", "e4 e5 Nf3 Nc6 Bc4 Be7 d3"),
        );
        verdict(
            "an opponent move covered by a sideline stays in book to the sideline's end",
            v("white", "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O"),
        );
        verdict("the learner leaves the line", v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4"));
        verdict(
            "the game ends inside the line (a tie)",
            v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3", "win"),
        );
        verdict(
            "the line ends first",
            v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O Bg4 h3", "draw"),
        );
        verdict(
            "a check sign in the game is ignored",
            v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 d6 d4 exd4 cxd4 Bb4+ Nc3"),
        );
        verdict(
            "a check sign in the book is ignored",
            v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 d6 d4 exd4 cxd4 Bb4 Nc3"),
            book.map((l) =>
                l.key === "italian-game/pianissimo"
                    ? { ...l, sans: l.sans.map((san) => (san === "Bb4" ? "Bb4+" : san)) }
                    : l,
            ),
        );
        verdict("annotations are ignored", v("white", "e4 e5 Nf3! Nc6 Bc4!? Bc5 c3 d6?! d4 exd4"));
        verdict("a sideline with its own family, reached and left", v("white", "e4 e5 Nf3 d6 Bc4"));
        verdict("the other white opening", v("white", "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5"));
        verdict("as Black, the learner leaves", v("black", "e4 c6 d4 d5 e5 c5"));
        verdict("as Black, the opponent leaves on move 2", v("black", "e4 c6 Nc3 d5"));
        verdict("as Black, a second main line to its end", v("black", "e4 c6 d4 d5 exd5 cxd5 c4"));
        verdict("an empty book", v("white", "e4 e5"), []);
    }

    const verdicts = sampleGames().map((x) => g.verdict(x, book));
    const summarise = (name: string, vs: GameVerdict[], b: BookLine[] = book) =>
        cases.push({
            name: `summarise: ${name}`,
            kind: "summarise",
            book: canon(b),
            verdicts: canon(vs),
            expect: canon(g.summarise(vs, b)),
        });
    const gone: GameVerdict = {
        id: "https://example.test/game/gone",
        endTime: iso(),
        color: "white",
        result: "loss",
        slug: "gone-opening",
        lineKey: "gone-opening/main",
        leftPly: 4,
        leftBy: "you",
        played: "d4",
        expected: "Bc4",
    };
    summarise("the sample games, a repeated game and an opening the book lost", [
        ...verdicts,
        verdicts[0]!,
        gone,
    ]);
    summarise("no games", []);
    summarise(
        "only games outside the book",
        verdicts.filter((v) => v.slug === undefined),
    );
    summarise(
        "equal losses and games keep book order",
        verdicts.filter((v) =>
            ["https://example.test/game/17", "https://example.test/game/12"].includes(v.id),
        ),
    );

    const spots = (name: string, vs: GameVerdict[], since: string | null) =>
        cases.push({
            name: `newHoleSpots: ${name}`,
            kind: "newHoleSpots",
            book: canon(book),
            verdicts: canon(vs),
            since,
            expect: canon(g.newHoleSpots(vs, book, since)),
        });
    {
        const times = verdicts.map((v) => v.endTime).sort();
        spots("every game (since null)", verdicts, null);
        spots("only games after since", verdicts, times[8]!);
        spots("nothing after the newest game", verdicts, times[times.length - 1]!);
        const one = verdicts.find((v) => v.id === "https://example.test/game/9")!;
        spots("a repeated game counts once", [one, one, { ...one }], null);
        spots("a line the book lost is skipped", [gone, { ...gone, id: `${gone.id}/2` }], null);
    }

    // --- Replay (lib/game-replay.ts) ----------------------------------------------------------
    const replayCase = (name: string, sans: string[]) => {
        const plies = replay(sans);
        cases.push({
            name: `replay: ${name}`,
            kind: "replay",
            sans,
            expect:
                plies &&
                plies.map((x) => ({ uci: x.uci, placement: placement(x.fen), epd: epdOf(x.fen) })),
        });
    };
    for (const r of REPLAY_GAMES) {
        const sans = r.moves.split(" ");
        const plies = replay(sans);
        // Guard the samples: a game meant to replay must, in the SANs chess.js itself writes.
        if (!r.fails && plies?.length !== sans.length)
            throw new Error(`replay sample "${r.name}" doesn't replay`);
        if (r.fails && plies) throw new Error(`replay sample "${r.name}" replays`);
        const bad = r.badAt ?? sans.length - 1;
        if (r.fails && !replay(sans.slice(0, bad)))
            throw new Error(`replay sample "${r.name}" fails before its bad move`);
        const game = newGame();
        const canonical = sans.map((san) => trySan(game, san)?.san.replace(/[+#]/g, ""));
        if (!r.fails && canonical.join(" ") !== sans.join(" "))
            throw new Error(`replay sample "${r.name}" isn't written as chess.js writes it`);
        replayCase(`${r.group}, ${r.name}`, sans);
    }
    for (let i = 0; i < 40; i++) {
        const seed = 1000 + i;
        const plies = i < 4 ? 160 : 16 + ((i * 37) % 64);
        replayCase(`random game ${seed} (${plies} plies at most)`, randomGame(seed, plies));
    }

    // --- Cloud evaluations: lines, verdicts, evaluation text, opening names -------------------
    for (const [name, sans, ucis] of LINE_CASES) {
        const fen = fenAfter(sans);
        const ucisOut = a.normaliseLine(fen, ucis);
        const sansOut = ucisOut && a.line(fen, ucisOut);
        cases.push({
            name: `line: ${name}`,
            kind: "line",
            sans,
            ucis,
            expect: ucisOut && sansOut ? { ucis: ucisOut, sans: sansOut } : null,
        });
    }
    for (let i = 0; i < 20; i++) {
        const seed = 2000 + i;
        const rand = seeded(seed);
        const game = randomGame(1000 + (i % 40), 160);
        const sans = game.slice(0, Math.floor(rand() * (game.length + 1)));
        const ucis = randomPv(fenAfter(sans), 1 + Math.floor(rand() * 12), rand);
        const fen = fenAfter(sans);
        const ucisOut = a.normaliseLine(fen, ucis);
        const sansOut = ucisOut && a.line(fen, ucisOut);
        cases.push({
            name: `line: random line ${seed} after ${sans.length} plies`,
            kind: "line",
            sans,
            ucis,
            expect: ucisOut && sansOut ? { ucis: ucisOut, sans: sansOut } : null,
        });
    }

    for (const [name, input] of verdictCases()) {
        const chance = input.before?.lines[0] && a.winChance(input.before.lines[0], input.mover);
        cases.push({
            name: `moveVerdict: ${name}`,
            kind: "moveVerdict",
            input: canon(input),
            expect: canon({
                verdict: a.verdict(input),
                lost: a.chanceLost(input),
                ...(chance === undefined ? {} : { chance }),
            }),
        });
    }

    for (const [name, l] of EVAL_TEXT_CASES) {
        cases.push({
            name: `evalText: ${name}`,
            kind: "evalText",
            line: canon(l),
            expect: a.evalText(l),
        });
    }

    const names = namesMap();
    for (const [name, moves, upTo] of OPENING_CASES) {
        const sans = moves ? moves.split(" ") : [];
        const plies = replay(sans);
        if (!plies) throw new Error(`opening sample "${name}" doesn't replay`);
        cases.push({
            name: `opening: ${name}`,
            kind: "opening",
            sans,
            ...(upTo === undefined ? {} : { upTo }),
            expect: canon(a.openingOf(names, plies, upTo)),
        });
    }

    // --- The games list: the learner's record and each row's position --------------------------
    for (const { name, games } of RECORD_CASES)
        cases.push({
            name: `record: ${name}`,
            kind: "record",
            games: canon(games),
            expect: canon(g.record(games)),
        });
    for (const [name, total, leftPly, namedPly] of THUMB_CASES)
        cases.push({
            name: `thumb: ${name}`,
            kind: "thumb",
            total,
            leftPly,
            namedPly,
            expect: a.thumbPly(total, leftPly, namedPly),
        });

    // --- Puzzles ----------------------------------------------------------------------------------
    {
        const A = "00sHx";
        const IG = "italian-game";
        type Try = [id: string, clean: boolean, ms: number, slug?: string];
        const puzzle = (name: string, start: ProgressState, tries: Try[]) => {
            let state = start;
            const expect = tries.map(([id, clean, ms, slug = IG]) => {
                state = p.withPuzzle(state, { id, slug, clean }, at(ms));
                return canon(state.puzzles ?? {});
            });
            cases.push({
                name: `puzzle: ${name}`,
                kind: "puzzle",
                start: canon(start),
                tries: tries.map(([id, clean, ms, slug = IG]) => ({
                    id,
                    slug,
                    clean,
                    now: iso(ms),
                })),
                expect,
                end: canon(state),
            });
        };
        const after = (...tries: Try[]) =>
            tries.reduce(
                (state, [id, clean, ms, slug = IG]) =>
                    p.withPuzzle(state, { id, slug, clean }, at(ms)),
                EMPTY,
            );

        puzzle("a clean first solve schedules nothing", EMPTY, [[A, true, 0]]);
        puzzle("a miss returns a day later", EMPTY, [[A, false, 0]]);
        puzzle("a clean solve right after a miss changes nothing", EMPTY, [
            [A, false, 0],
            [A, true, MIN],
            [A, true, DAY - 1],
        ]);
        puzzle("clean twice when due clears it", EMPTY, [
            [A, false, 0],
            [A, true, DAY],
            [A, true, 2 * DAY], // early at step 2: no change
            [A, true, 4 * DAY],
        ]);
        puzzle("a miss at step 2 starts over", EMPTY, [
            [A, false, 0],
            [A, true, 2 * DAY],
            [A, false, 5 * DAY],
            [A, true, 6 * DAY],
            [A, true, 9 * DAY],
        ]);
        puzzle("a miss before it's due moves the date on", EMPTY, [
            [A, false, 0],
            [A, false, HOUR],
            [A, true, DAY],
            [A, true, DAY + HOUR],
            [A, false, DAY + 2 * HOUR],
        ]);
        puzzle("solved, then missed later: solved stays true", EMPTY, [
            [A, true, 0],
            [A, false, 3 * DAY],
        ]);
        puzzle("solved again with nothing scheduled only moves at", EMPTY, [
            [A, true, 0],
            [A, true, DAY],
        ]);
        puzzle("due exactly at `due`, not a millisecond before", EMPTY, [
            [A, false, 123],
            [A, true, DAY + 122],
            [A, true, DAY + 123],
            [A, true, 4 * DAY + 122],
            [A, true, 4 * DAY + 123],
        ]);
        puzzle("a try takes the slug it's given", EMPTY, [
            [A, false, 0, "italian-game"],
            [A, true, DAY, "evans-gambit"],
        ]);
        puzzle(
            "the rest of the state, and other puzzles, are kept",
            p.withRepertoire(
                p.withPuzzle(late, { id: "zz9Zz", slug: "ruy-lopez", clean: false }, at()),
                IG,
                true,
                at(),
            ),
            [
                [A, true, DAY],
                ["01aBc", false, DAY],
            ],
        );

        // Due at 1 day: Zz111 and aa111 (equal dates: plain text order, capitals first); an hour
        // later: bb222. cc333 solved; dd444 waiting; ee555 due and solved before.
        const mixed = after(
            ["bb222", false, HOUR],
            ["aa111", false, 0],
            ["Zz111", false, 0, "ruy-lopez"],
            ["cc333", true, 0],
            ["ee555", true, 0],
            ["ee555", false, HOUR / 2],
            ["dd444", false, DAY],
        );
        const NOW = DAY + HOUR;
        const due = (name: string, state: ProgressState, ms: number) =>
            cases.push({
                name: `puzzleDue: ${name}`,
                kind: "puzzleDue",
                state: canon(state),
                now: iso(ms),
                expect: canon(p.duePuzzles(state, at(ms))),
            });
        due("no puzzles", EMPTY, 0);
        due("nothing due a millisecond before", mixed, DAY - 1);
        due("equal dates go by id, capitals first", mixed, DAY);
        due("most overdue first, up to exactly now", mixed, NOW);
        due("all scheduled ones once overdue", mixed, 30 * DAY);

        const counts = (name: string, state: ProgressState, ids: string[], ms: number) =>
            cases.push({
                name: `puzzleCounts: ${name}`,
                kind: "puzzleCounts",
                state: canon(state),
                ids,
                now: iso(ms),
                expect: canon(p.puzzleCounts(state, ids, at(ms))),
            });
        const ALL = ["aa111", "bb222", "cc333", "dd444", "ee555", "ff666", "gg777"];
        counts("nothing tried", EMPTY, ALL, 0);
        counts("an empty set", mixed, [], NOW);
        counts("solved, tried, due and waiting; other puzzles don't count", mixed, ALL, NOW);
        counts("all waiting before the first is due", mixed, ALL, DAY - 1);
        counts("all due later", mixed, ALL, 30 * DAY);

        const pick = (
            name: string,
            state: ProgressState,
            sets: PuzzleSet[],
            ms: number,
            size: number,
        ) =>
            cases.push({
                name: `puzzlePick: ${name}`,
                kind: "puzzlePick",
                state: canon(state),
                sets: canon(sets),
                now: iso(ms),
                size: size === Infinity ? null : size,
                expect: canon(p.pickPuzzles(state, sets, at(ms), size)),
            });
        const italian: PuzzleSet = { slug: IG, ids: ALL };
        const ruy: PuzzleSet = { slug: "ruy-lopez", ids: ["rr111", "Zz111", "rr222", "rr333"] };
        const vienna: PuzzleSet = { slug: "vienna-game", ids: ["vv111"] };
        const sets = [ruy, vienna, italian];
        pick("one set, no limit: everything untried, easiest first", EMPTY, [italian], 0, Infinity);
        pick(
            "one set: due first, then untried; solved and waiting left out",
            mixed,
            [italian],
            NOW,
            Infinity,
        );
        pick("one from each set in turn, in set order", EMPTY, sets, 0, Infinity);
        pick("due across sets first, then in turn", mixed, sets, NOW, p.PUZZLE_MIX);
        pick("the size cuts a round short", EMPTY, sets, 0, 5);
        pick("the size cuts the due ones", mixed, sets, NOW, 2);
        pick("size 0", mixed, sets, NOW, 0);
        pick("no sets", mixed, [], NOW, p.PUZZLE_MIX);
        pick("a due puzzle outside the sets isn't picked", mixed, [vienna], NOW, p.PUZZLE_MIX);
        pick(
            "a due puzzle takes its set's slug",
            mixed,
            [{ slug: "evans-gambit", ids: ["bb222", "aa111"] }],
            NOW,
            p.PUZZLE_MIX,
        );
        pick(
            "all solved or waiting: nothing",
            mixed,
            [{ slug: IG, ids: ["cc333", "dd444"] }],
            NOW,
            p.PUZZLE_MIX,
        );

        {
            // Twelve openings of three puzzles, more than one mix holds: each mix, solved, moves on
            // to the openings with the fewest tried.
            const twelve: PuzzleSet[] = Array.from({ length: 12 }, (_, i) => {
                const slug = `opening-${String(i + 1).padStart(2, "0")}`;
                return { slug, ids: [1, 2, 3].map((n) => `${slug}-${n}`) };
            });
            let state = EMPTY;
            for (let mix = 1; mix <= 5; mix++) {
                const ms = mix * MIN;
                pick(`twelve openings, mix ${mix}`, state, twelve, ms, p.PUZZLE_MIX);
                for (const ref of p.pickPuzzles(state, twelve, at(ms), p.PUZZLE_MIX))
                    state = p.withPuzzle(state, { ...ref, clean: true }, at(ms));
            }
            pick(
                "missed puzzles count as tried when choosing whose turn is first",
                after(["opening-01-1", false, 0, "opening-01"]),
                twelve.slice(0, 3),
                DAY,
                5,
            );
        }

        const row = { puzzle_id: A, slug: IG, solved: false, step: 1, due: iso(DAY), at: iso() };
        const done = { ...row, solved: true, step: 0, due: null };
        const puzzleRows = (name: string, rows: unknown[]) => {
            const marks = p.fromPuzzleRows(rows);
            cases.push({
                name: `puzzleRows: ${name}`,
                kind: "puzzleRows",
                rows: rows as Json[],
                expect: canon(marks),
                written: Object.keys(marks)
                    .sort()
                    .map((id) => canon(p.toPuzzleRow(id, marks[id]!))),
            });
        };
        puzzleRows("none", []);
        puzzleRows("each step", [
            row,
            { ...row, puzzle_id: "01aBc", solved: true, step: 2 },
            { ...done, puzzle_id: "02dEf" },
        ]);
        puzzleRows("Postgres dates become toISOString's form", [
            { ...row, due: "2026-03-02T09:00:00+00:00", at: "2026-03-01T09:00:00.12+00:00" },
            { ...done, puzzle_id: "01aBc", at: "2026-03-01T09:00:00.123456+00:00" },
            { ...done, puzzle_id: "02dEf", at: "2026-03-01T11:30:00.5+02:30" },
            { ...done, puzzle_id: "03gHi", at: "2026-02-28T23:00:00-10:00" },
        ]);
        // What both readers (storage and rows) drop.
        const BAD: [string, object][] = [
            ["slug-empty", { slug: "" }],
            ["slug-number", { slug: 7 }],
            ["solved-string", { solved: "true" }],
            ["solved-null", { solved: null }],
            ["step-three", { step: 3 }],
            ["step-half", { step: 1.5 }],
            ["step-string", { step: "1" }],
            ["step-negative", { step: -1 }],
            ["at-null", { at: null }],
            ["at-word", { at: "nope" }],
            ["at-number", { at: 5 }],
            ["at-digits", { at: "5" }],
            ["at-day-only", { at: "2026-03-01" }],
            ["at-no-offset", { at: "2026-03-01T09:00:00" }],
            ["due-word", { due: "nope" }],
            ["due-missing", { due: null }],
            ["due-without-step", { step: 0 }],
        ];
        puzzleRows("malformed rows are dropped, good ones kept", [
            null,
            7,
            "x",
            [],
            {},
            { ...row, puzzle_id: "" },
            { ...row, puzzle_id: 7 },
            ...BAD.map(([id, bad]) => ({ ...row, puzzle_id: id, ...bad })),
            { ...row, extra: 1 },
        ]);

        const mark = { slug: IG, at: iso(), solved: false, step: 1, due: iso(DAY) };
        const stored = (puzzles: unknown) => J({ version: 1, lines: {}, puzzles });
        parse("parse: puzzles round-trip", J(mixed));
        parse(
            "parse: malformed puzzle marks are dropped, good ones kept; dates normalised",
            stored({
                "": mark,
                "is-null": null,
                "an-array": [],
                "a-string": "x",
                ...Object.fromEntries(BAD.map(([id, bad]) => [id, { ...mark, ...bad }])),
                [A]: { ...mark, extra: 1 },
                "01aBc": { ...mark, at: "2026-03-01T09:00:00Z", due: "2026-03-02T10:00:00+01:00" },
                "02dEf": { slug: IG, at: iso(), solved: true, step: 0 }, // no `due` key: null
            }),
        );
        for (const [label, puzzles] of [
            ["an array", [mark]],
            ["a string", "x"],
            ["null", null],
            ["empty", {}],
            ["all malformed", { [A]: { ...mark, step: 9 } }],
        ] as const)
            parse(`parse: puzzles ${label} is left out`, stored(puzzles));

        const missed = after([A, false, 0]);
        const back = after([A, false, 0], [A, true, DAY]);
        merge("merge: puzzles, the later at wins (remote)", missed, back);
        merge("merge: puzzles, the later at wins (local)", back, missed);
        merge(
            "merge: puzzles, a later miss sets the schedule but keeps the solve (remote)",
            after([A, true, 0]),
            after([A, false, HOUR]),
        );
        merge(
            "merge: puzzles, a later miss sets the schedule but keeps the solve (local)",
            after([A, false, HOUR]),
            after([A, true, 0]),
        );
        merge("merge: puzzles, equal at keeps the local mark", after([A, true, 0]), missed);
        merge(
            "merge: puzzles on only one side are kept, both ways",
            after(["01aBc", false, 0], [A, true, DAY]),
            after(["02dEf", true, 0], [A, false, 0]),
        );
        merge("merge: a remote without puzzles keeps the local ones", mixed, early);
        merge("merge: a local without puzzles takes the remote ones", early, mixed);
    }

    return { version: 1, generatedBy: "scripts/gen-progress-vectors.ts", cases };
}

// A rows case is only valid if progress.ts itself round-trips it: fromRows(rows) is the state.
// Returns the names of rows cases that don't.
export function rowsProblems(doc: Json, p: Progress = progress): string[] {
    type RowsCase = { name: string; kind: string; [k: string]: Json };
    return (doc as { cases: RowsCase[] }).cases
        .filter((c) => c.kind === "rows")
        .filter(
            (c) =>
                JSON.stringify(
                    canon(p.fromRows(c.rows as unknown[], c.lastOpened, c.repertoire, c.chesscom)),
                ) !== JSON.stringify(c.state),
        )
        .map((c) => c.name);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const doc = buildVectors();
    const bad = rowsProblems(doc);
    if (bad.length) throw new Error(`rows cases that don't round-trip: ${bad.join("; ")}`);
    writeFileSync(VECTORS_PATH, renderVectors(doc));
    const cases = (doc as { cases: { kind: string }[] }).cases;
    const kinds = new Map<string, number>();
    for (const c of cases) kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1);
    console.log(
        `wrote ${cases.length} parity vectors (${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")})`,
    );
}
