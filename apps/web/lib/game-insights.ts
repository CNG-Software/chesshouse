// "Your games" (docs/decisions/learning.md): what a learner's own Chess.com games say about the
// openings Chesshouse teaches. Pure, data-free and the REFERENCE: the iPhone app's
// Games/GameInsights.swift reproduces it from the parity vectors (fixtures/progress-vectors.json).
//
// No chess rules (non-negotiable 6): a game is compared with our lines as SAN TEXT. Movetext
// parsing only drops comments, move numbers, annotations and the result. The cost: a game that
// reaches one of our positions by another move order isn't recognised.
//
// Plies are 0-based indexes into a line's steps, like trouble-spot keys: ply 0 is White's first
// move, so a ply's move number is Math.floor(ply / 2) + 1.

export type Color = "white" | "black";
export type GameResult = "win" | "loss" | "draw";

// One line of ours, as the analysis needs it (the static /data/book route on the web).
export type BookLine = {
    key: string; // "slug/lineId"
    slug: string;
    opening: string; // the opening's name
    side: Color; // the learner's side in this opening
    kind: "main" | "sideline";
    familyPly: number; // 1-based (Line.familyPly): plies from the start that reach the opening
    sans: string[]; // the line's moves, SAN with + and # stripped
    ucis: string[]; // the same moves as UCI (for trouble marks)
    name?: string; // the line's name, for display; not used by the analysis or the vectors
};

// One finished game, from the learner's side.
export type GameInput = {
    id: string; // the game's URL
    endTime: string; // ISO-8601
    color: Color; // the learner's colour in it
    result: GameResult;
    sans: string[]; // movetext(pgn)
};

export type GameVerdict = {
    id: string;
    endTime: string;
    color: Color;
    result: GameResult;
    // Absent when the game never reached one of our openings for the learner's colour.
    slug?: string;
    lineKey?: string; // the line it followed longest (first in content order on a tie)
    // Where it left that line (0-based ply), who left it, with what, and what the line plays.
    // Absent when the game followed the line to its end (or ended inside it).
    leftPly?: number;
    leftBy?: "you" | "opponent";
    played?: string;
    expected?: string;
};

// A move of ours the learner keeps leaving.
export type Hole = {
    lineKey: string;
    ply: number;
    expectedSan: string;
    playedSan: string; // the learner's most common replacement
    count: number; // games that left the line here on the learner's move
    losses: number; // of those, games lost
};

// Where opponents leave our line (not a learner mistake), and our sideline for it if we have one.
export type OpponentExit = { lineKey: string; ply: number; playedSan: string; count: number };

export type OpeningInsight = {
    slug: string;
    opening: string;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    recent: { games: number; losses: number }; // the last RECENT games in this opening
    holes: Hole[]; // most games first
    opponentExits: OpponentExit[]; // most games first
};

export type Summary = {
    openings: OpeningInsight[]; // most losses first, then most games
    outside: number; // games in openings we don't teach (or as the other colour)
    total: number;
};

// Wins, draws and losses over some games.
export type Tally = { games: number; wins: number; draws: number; losses: number };
// The learner's results in one Lichess opening family, with one colour.
export type OpeningRecord = Tally & { family: string; color: Color };
export type GamesRecord = {
    all: Tally;
    white: Tally; // the learner played White
    black: Tally;
    best: OpeningRecord | null; // the highest score, null unless there's a real best and worst
    worst: OpeningRecord | null;
};
// An opening counts for best and worst from this many games on.
export const RECORD_MIN_GAMES = 5;

export const RECENT = 10;
// A hole becomes a trouble spot only once it shows up in this many analysed games, so a one-off
// slip doesn't fill Review.
export const HOLE_MIN_GAMES = 2;

export type HoleSpot = { key: string; ply: number; uci: string; san: string };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// A SAN as compared: check, mate and annotation marks dropped ("Bxf7+" and "Bxf7!?" are "Bxf7").
const bare = (san: string) => san.replace(/[+#!?]/g, "");

// The SAN moves of a PGN's movetext, with + # ! ? stripped: headers, {comments}, (variations),
// $NAGs, move numbers ("1." and "1...") and the result token are dropped.
//
// In this order (the Swift twin does the same): tag pairs `[Name "value"]` (the value may hold
// escaped quotes), `{...}` comments, `;` comments to the end of the line, `%` escape lines,
// parenthesised variations (innermost first, until none is left) and `$n` NAGs are cut. What is
// left is split on whitespace; a result token (1-0, 0-1, 1/2-1/2, *) is skipped, a leading move
// number (digits then dots, "12." "12..." or a bare "...") is cut, then + # ! ? are dropped, and
// an empty token is skipped.
export function movetext(pgn: string): string[] {
    let text = pgn
        .replace(/\[[^\]"]*"(?:[^"\\]|\\.)*"\s*\]/g, " ")
        .replace(/\{[^}]*\}/g, " ")
        .replace(/;[^\n]*/g, " ")
        .replace(/^%[^\n]*/gm, " ");
    for (let prev = ""; prev !== text;) {
        prev = text;
        text = text.replace(/\([^()]*\)/g, " ");
    }
    text = text.replace(/\$\d+/g, " ");
    const out: string[] = [];
    for (const token of text.split(/\s+/)) {
        if (RESULTS.has(token)) continue;
        const san = bare(token.replace(/^\d*\.+/, ""));
        if (san) out.push(san);
    }
    return out;
}

const RESULTS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);
const DRAWS = new Set([
    "agreed",
    "repetition",
    "stalemate",
    "insufficient",
    "50move",
    "timevsinsufficient",
]);

// A Chess.com player `result` code as the learner's result: "win", the draw codes (agreed,
// repetition, stalemate, insufficient, 50move, timevsinsufficient), anything else a loss.
export function resultOf(code: string): GameResult {
    if (code === "win") return "win";
    return DRAWS.has(code) ? "draw" : "loss";
}

// How one game went against our lines for the learner's colour. A game belongs to an opening
// once it has followed one of that opening's lines for at least familyPly plies.
//
// Precisely (the Swift twin does the same): SANs are compared bare (see `bare`) on both sides.
// Only lines with side === game.color are candidates. A line's match is the number of plies
// from the start where the game and the line play the same move. An opening is reached when one
// of its lines (main or sideline) matched at least max(1, familyPly) plies. The verdict's line is
// the line of a reached opening with the longest match, the first in book order on a tie; that
// sets slug and lineKey. If both the game and that line go on past the match, the game left it
// there: no line of the opening plays the game's move at that ply (else that line would match
// longer), so leftPly is the match, leftBy is "you" when the ply is the learner's (an even ply
// is White's), played is the game's move and expected the line's. A game that ended inside the
// line, or a line that ended first, has no leftPly.
export function verdict(game: GameInput, book: BookLine[]): GameVerdict {
    const base: GameVerdict = {
        id: game.id,
        endTime: game.endTime,
        color: game.color,
        result: game.result,
    };
    const sans = game.sans.map(bare);
    const lines = book.filter((l) => l.side === game.color);
    const matched = lines.map((l) => {
        let n = 0;
        while (n < l.sans.length && n < sans.length && bare(l.sans[n]!) === sans[n]) n++;
        return n;
    });
    const reached = new Set(
        lines.filter((l, i) => matched[i]! >= Math.max(1, l.familyPly)).map((l) => l.slug),
    );
    let best = -1;
    for (const [i, l] of lines.entries())
        if (reached.has(l.slug) && (best < 0 || matched[i]! > matched[best]!)) best = i;
    const line = lines[best];
    if (!line) return base;
    const out: GameVerdict = { ...base, slug: line.slug, lineKey: line.key };
    const ply = matched[best]!;
    if (ply >= line.sans.length || ply >= sans.length) return out;
    const yours = (ply % 2 === 0) === (game.color === "white");
    return {
        ...out,
        leftPly: ply,
        leftBy: yours ? "you" : "opponent",
        played: sans[ply]!,
        expected: bare(line.sans[ply]!),
    };
}

// Newest first by endTime (ISO strings, compared as strings), then by id; and oldest first.
const newestFirst = (a: GameVerdict, b: GameVerdict) =>
    cmp(b.endTime, a.endTime) || cmp(a.id, b.id);
const oldestFirst = (a: GameVerdict, b: GameVerdict) =>
    cmp(a.endTime, b.endTime) || cmp(a.id, b.id);

// Each game once: a repeated id keeps its first verdict.
function unique(verdicts: GameVerdict[]): GameVerdict[] {
    const seen = new Set<string>();
    return verdicts.filter((v) => !seen.has(v.id) && Boolean(seen.add(v.id)));
}

// A learner's own exit from a line, keyed by (lineKey, ply).
const holeKey = (v: GameVerdict) =>
    v.leftBy === "you" && v.lineKey !== undefined && v.leftPly !== undefined
        ? `${v.lineKey}\n${v.leftPly}`
        : null;

// The verdicts per opening. Verdicts are taken newest first by endTime.
//
// Precisely: verdicts are deduplicated by id (the first kept) and sorted newest first (endTime
// descending, then id ascending). A verdict without a slug, or with a slug the book doesn't have,
// counts as outside. Per opening: the counts by result, and `recent` over its first RECENT games.
// Holes group the learner's exits (leftBy "you") by (lineKey, leftPly): expectedSan is the
// newest game's `expected`, playedSan the most common `played` (ties: the smallest string),
// count the games, losses the lost ones; sorted by count, then losses (both descending), then
// ply, then lineKey. Opponent exits group leftBy "opponent" by (lineKey, leftPly, played),
// sorted by count descending, then ply, lineKey and playedSan. Openings are sorted by losses,
// then games (both descending), then book order.
export function summarise(verdicts: GameVerdict[], book: BookLine[]): Summary {
    const order = new Map<string, { index: number; opening: string }>();
    for (const [index, l] of book.entries())
        if (!order.has(l.slug)) order.set(l.slug, { index, opening: l.opening });
    const games = unique(verdicts).sort(newestFirst);
    const bySlug = new Map<string, GameVerdict[]>();
    let outside = 0;
    for (const v of games) {
        if (v.slug === undefined || !order.has(v.slug)) outside++;
        else bySlug.set(v.slug, [...(bySlug.get(v.slug) ?? []), v]);
    }
    const lost = (vs: GameVerdict[]) => vs.filter((v) => v.result === "loss").length;
    const openings: OpeningInsight[] = [...bySlug].map(([slug, vs]) => {
        const holes = new Map<string, { hole: Hole; played: Map<string, number> }>();
        const exits = new Map<string, OpponentExit>();
        for (const v of vs) {
            const key = holeKey(v);
            if (key !== null) {
                const h = holes.get(key) ?? {
                    hole: {
                        lineKey: v.lineKey!,
                        ply: v.leftPly!,
                        expectedSan: v.expected ?? "",
                        playedSan: "",
                        count: 0,
                        losses: 0,
                    },
                    played: new Map<string, number>(),
                };
                h.hole.count++;
                if (v.result === "loss") h.hole.losses++;
                const played = v.played ?? "";
                h.played.set(played, (h.played.get(played) ?? 0) + 1);
                holes.set(key, h);
            } else if (
                v.leftBy === "opponent" &&
                v.lineKey !== undefined &&
                v.leftPly !== undefined
            ) {
                const played = v.played ?? "";
                const k = `${v.lineKey}\n${v.leftPly}\n${played}`;
                const e = exits.get(k) ?? {
                    lineKey: v.lineKey,
                    ply: v.leftPly,
                    playedSan: played,
                    count: 0,
                };
                e.count++;
                exits.set(k, e);
            }
        }
        return {
            slug,
            opening: order.get(slug)!.opening,
            games: vs.length,
            wins: vs.filter((v) => v.result === "win").length,
            losses: lost(vs),
            draws: vs.filter((v) => v.result === "draw").length,
            recent: { games: Math.min(RECENT, vs.length), losses: lost(vs.slice(0, RECENT)) },
            holes: [...holes.values()]
                .map(({ hole, played }) => {
                    let playedSan = "";
                    let most = 0;
                    for (const [san, n] of played)
                        if (n > most || (n === most && san < playedSan)) {
                            playedSan = san;
                            most = n;
                        }
                    return { ...hole, playedSan };
                })
                .sort(
                    (a, b) =>
                        b.count - a.count ||
                        b.losses - a.losses ||
                        a.ply - b.ply ||
                        cmp(a.lineKey, b.lineKey),
                ),
            opponentExits: [...exits.values()].sort(
                (a, b) =>
                    b.count - a.count ||
                    a.ply - b.ply ||
                    cmp(a.lineKey, b.lineKey) ||
                    cmp(a.playedSan, b.playedSan),
            ),
        };
    });
    openings.sort(
        (a, b) =>
            b.losses - a.losses ||
            b.games - a.games ||
            order.get(a.slug)!.index - order.get(b.slug)!.index,
    );
    return { openings, outside, total: games.length };
}

// The trouble spots to add: one per game newer than `since` (endTime > since; all when null)
// that left a line on the learner's move at a (lineKey, ply) seen in at least HOLE_MIN_GAMES of
// all the verdicts. Oldest game first; the mark is our move at that ply (uci and san).
//
// Precisely: verdicts are deduplicated by id (the first kept); endTimes compare as strings;
// "oldest first" is endTime ascending, then id ascending; a game whose line or ply the book
// doesn't have is skipped.
export function newHoleSpots(
    verdicts: GameVerdict[],
    book: BookLine[],
    since: string | null,
): HoleSpot[] {
    const games = unique(verdicts);
    const seen = new Map<string, number>();
    for (const v of games) {
        const key = holeKey(v);
        if (key !== null) seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    const lines = new Map<string, BookLine>();
    for (const l of book) if (!lines.has(l.key)) lines.set(l.key, l);
    const out: HoleSpot[] = [];
    for (const v of games.sort(oldestFirst)) {
        const key = holeKey(v);
        if (key === null || (since !== null && !(v.endTime > since))) continue;
        if ((seen.get(key) ?? 0) < HOLE_MIN_GAMES) continue;
        const line = lines.get(v.lineKey!);
        const uci = line?.ucis[v.leftPly!];
        const san = line?.sans[v.leftPly!];
        if (uci && san) out.push({ key: v.lineKey!, ply: v.leftPly!, uci, san });
    }
    return out;
}

// The learner's record over `games`: totals, by colour, and their best and worst openings. An
// opening is a Lichess family with one colour ("Sicilian Defense" as Black); games without a
// name (family null) count in the totals only. Its score is (wins + draws / 2) / games. Best is
// the highest score, worst the lowest, among openings with at least RECORD_MIN_GAMES games; ties
// go to more games, then the family name, then White before Black. Both are null unless at least
// two openings qualify and the best score is higher than the worst. Compare scores exactly, in
// whole numbers ((2 * wins + draws) * other.games), so the Swift twin can't differ by rounding.
export function record(
    games: { color: Color; result: GameResult; family: string | null }[],
): GamesRecord {
    const tally = (of: { result: GameResult }[]): Tally => ({
        games: of.length,
        wins: of.filter((g) => g.result === "win").length,
        draws: of.filter((g) => g.result === "draw").length,
        losses: of.filter((g) => g.result === "loss").length,
    });
    const groups = new Map<string, { family: string; color: Color; games: typeof games }>();
    for (const g of games) {
        if (g.family === null) continue;
        const key = `${g.color}\n${g.family}`;
        const group = groups.get(key) ?? { family: g.family, color: g.color, games: [] };
        group.games.push(g);
        groups.set(key, group);
    }
    const openings: OpeningRecord[] = [...groups.values()]
        .filter((o) => o.games.length >= RECORD_MIN_GAMES)
        .map((o) => ({ family: o.family, color: o.color, ...tally(o.games) }));
    // Above 0 when a scores higher than b.
    const score = (a: Tally, b: Tally) =>
        (2 * a.wins + a.draws) * b.games - (2 * b.wins + b.draws) * a.games;
    const tie = (a: OpeningRecord, b: OpeningRecord) =>
        b.games - a.games ||
        cmp(a.family, b.family) ||
        (a.color === b.color ? 0 : a.color === "white" ? -1 : 1);
    const best = [...openings].sort((a, b) => score(b, a) || tie(a, b))[0];
    const worst = [...openings].sort((a, b) => score(a, b) || tie(a, b))[0];
    const real = best !== undefined && worst !== undefined && score(best, worst) > 0;
    return {
        all: tally(games),
        white: tally(games.filter((g) => g.color === "white")),
        black: tally(games.filter((g) => g.color === "black")),
        best: real ? best : null,
        worst: real ? worst : null,
    };
}
