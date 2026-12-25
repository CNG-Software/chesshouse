// THE only module that calls Lichess: its cloud evaluations (positions Lichess has already
// analysed), for the game viewer's best moves ("Your games"). No engine runs here.
//
// GET https://lichess.org/api/cloud-eval?fen=<fen>&multiPv=3 (no token; CORS *):
//   200 {fen, knodes, depth, pvs: [{moves: "g1f3 d7d6 ...", cp} | {moves, mate}]}
//   404 when Lichess has no evaluation for the position.
//   429 when we ask too fast: everything pauses for a full minute.
// - Requests are serial: at most one in flight, in the order asked. An abort cancels a request
//   still waiting in the queue; one already sent is left to finish (and cached), so stepping
//   quickly through a game never has more than one request out.
// - null means only a 404. A network error, any other status or an unreadable body is "failed",
//   which is never cached: asking again later may work.
// - Lichess writes castling as king-takes-rook ("e1h1"); `lines` hold standard UCI ("e1g1").
// - Cache: in memory, plus localStorage `chesshouse.evals.v1` (the 300 most recently used
//   positions, validated on read). A 404 is remembered for this session only.
// The swift twin is Games/CloudEvalClient.swift.
import { epdOf, newGame, tryMove, uciSquares } from "@chesshouse/shared/chess";

export type EvalLine = {
    ucis: string[]; // standard UCI from the position, best first ("g1f3", "e1g1", "e7e8q")
    cp?: number; // centipawns from WHITE's point of view, as Lichess gives them (+ = White better)
    mate?: number; // mate in n, also from White's view: +3 White mates in 3, -2 Black mates in 2
};

export type CloudEval = { depth: number; lines: EvalLine[] }; // lines best first, 1..3

// The evaluation of a position: null ONLY when Lichess has none (a 404); "paused" while a 429
// pause runs, or when `signal` aborts (answered at once: a request still queued is skipped, one
// already sent finishes and is cached for next time); "failed" on a network error, another
// non-200 status or an unreadable body (never cached).
export async function getEval(
    fen: string,
    { signal }: { signal?: AbortSignal } = {},
): Promise<CloudEval | null | "paused" | "failed"> {
    const key = epdOf(fen);
    const known = cached(key);
    if (known) return known;
    if (missing.has(key)) return null;
    if (signal?.aborted || pausedUntil() !== null) return "paused";
    const queued = serially(async () => {
        // Another request may have fetched this position, or a 429 come back, while it waited.
        const known = cached(key);
        if (known) return known;
        if (missing.has(key)) return null;
        if (signal?.aborted || pausedUntil() !== null) return "paused";
        // From here on the signal is ignored: the answer is worth caching whoever waits for it.
        let body: unknown;
        try {
            const res = await fetch(`${ENDPOINT}?fen=${encodeURIComponent(fen)}&multiPv=3`);
            if (res.status === 404) {
                missing.add(key);
                return null;
            }
            if (res.status === 429) {
                pauseEnd = Date.now() + PAUSE_MS;
                return "paused";
            }
            if (!res.ok) return "failed";
            body = await res.json();
        } catch {
            return "failed";
        }
        const result = fromLichess(fen, body);
        if (!result) return "failed"; // a 200 with nothing usable in it
        remember(key, result);
        return result;
    });
    if (!signal) return queued;
    // An abort answers the caller at once; the task skips its fetch if it hasn't started it.
    return Promise.race([
        queued,
        new Promise<"paused">((resolve) =>
            signal.addEventListener("abort", () => resolve("paused"), { once: true }),
        ),
    ]);
}

// When the current pause ends (ms since epoch), or null when not paused. For the UI's message.
export function pausedUntil(): number | null {
    return pauseEnd > Date.now() ? pauseEnd : null;
}

// A Lichess line (king-takes-rook castling, "e1h1") from `fen` in standard UCI ("e1g1"), or null
// as soon as a move can't be played. Plays the line through @chesshouse/shared (chess.ts), so a
// king move onto its own rook is read as castling. getEval drops lines that come back null.
// Exported for check-progress; the swift twin is GameReplay.line(after:ucis:).
export function normaliseLine(fen: string, ucis: string[]): string[] | null {
    let game: ReturnType<typeof newGame>;
    try {
        game = newGame(fen);
    } catch {
        return null;
    }
    const out: string[] = [];
    for (const raw of ucis) {
        if (!UCI.test(raw)) return null;
        const uci = castling(game.fen(), raw);
        const { from, to } = uciSquares(uci);
        const promotion = uci[4] as "q" | "r" | "b" | "n" | undefined;
        const move = tryMove(game, promotion ? { from, to, promotion } : { from, to });
        // chess.js ignores a stray promotion letter, so the move must come back as asked.
        if (!move || move.uci !== uci) return null;
        out.push(uci);
    }
    return out;
}

// --- Internals -------------------------------------------------------------------------------

const ENDPOINT = "https://lichess.org/api/cloud-eval";
const STORAGE_KEY = "chesshouse.evals.v1";
const KEEP = 300; // positions kept in localStorage, most recently used
const PAUSE_MS = 60_000;
const MAX_MOVES = 12; // per line: the viewer shows a short line, not the whole search
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

const memory = new Map<string, CloudEval>(); // by epd; insertion order is recency
const missing = new Set<string>(); // 404s, this session only
let pauseEnd = 0;
let queue: Promise<unknown> = Promise.resolve();
let restored = false;
let saving = false;

// Runs `task` after every earlier one has settled: one request in flight, first come first served.
function serially<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
}

// A king on e1/e8 moving onto its own rook on the a- or h-file of its rank is castling, written
// the Lichess way: e1h1 -> e1g1, e1a1 -> e1c1 (e8 likewise). Reads only the FEN's placement.
function castling(fen: string, uci: string): string {
    if (uci.length !== 4) return uci;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const rank = from[1];
    if (from[0] !== "e" || (rank !== "1" && rank !== "8") || to[1] !== rank) return uci;
    if (to[0] !== "a" && to[0] !== "h") return uci;
    const row = (fen.split(" ")[0] ?? "").split("/")[rank === "1" ? 7 : 0] ?? "";
    const squares = row.replace(/\d/g, (n) => ".".repeat(Number(n)));
    const [king, rook] = rank === "1" ? ["K", "R"] : ["k", "r"];
    if (squares[4] !== king || squares[to.charCodeAt(0) - 97] !== rook) return uci;
    return `${from}${to[0] === "h" ? "g" : "c"}${rank}`;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function isLine(v: unknown): v is EvalLine {
    if (typeof v !== "object" || v === null) return false;
    const l = v as Record<string, unknown>;
    return (
        Array.isArray(l.ucis) &&
        l.ucis.length > 0 &&
        l.ucis.every((u) => typeof u === "string" && UCI.test(u)) &&
        (isNum(l.cp) ? l.mate === undefined : isNum(l.mate) && l.cp === undefined)
    );
}

function isEval(v: unknown): v is CloudEval {
    if (typeof v !== "object" || v === null) return false;
    const e = v as Record<string, unknown>;
    return (
        isNum(e.depth) &&
        Array.isArray(e.lines) &&
        e.lines.length > 0 &&
        e.lines.length <= 3 &&
        e.lines.every(isLine)
    );
}

// Lichess's answer as a CloudEval: lines in standard UCI, at most MAX_MOVES long, unplayable
// ones dropped. null when nothing usable is left.
function fromLichess(fen: string, body: unknown): CloudEval | null {
    if (typeof body !== "object" || body === null) return null;
    const { depth, pvs } = body as { depth?: unknown; pvs?: unknown };
    if (!Array.isArray(pvs)) return null;
    const lines: EvalLine[] = [];
    for (const pv of pvs.slice(0, 3)) {
        if (typeof pv !== "object" || pv === null) continue;
        const { moves, cp, mate } = pv as { moves?: unknown; cp?: unknown; mate?: unknown };
        if (typeof moves !== "string") continue;
        const raw = moves.split(" ").filter(Boolean).slice(0, MAX_MOVES);
        const ucis = raw.length ? normaliseLine(fen, raw) : null;
        if (!ucis) continue;
        if (isNum(cp)) lines.push({ ucis, cp });
        else if (isNum(mate)) lines.push({ ucis, mate });
    }
    return lines.length ? { depth: isNum(depth) ? depth : 0, lines } : null;
}

function storage(): Storage | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage;
    } catch {
        return null;
    }
}

// Loads the saved positions into memory once. Anything malformed starts fresh.
function restore() {
    if (restored) return;
    restored = true;
    try {
        const raw = storage()?.getItem(STORAGE_KEY);
        if (!raw) return;
        const saved: unknown = JSON.parse(raw);
        if (!Array.isArray(saved)) return;
        for (const entry of saved) {
            if (!Array.isArray(entry) || entry.length !== 2) continue;
            const [key, value] = entry as [unknown, unknown];
            if (typeof key === "string" && isEval(value) && !memory.has(key)) {
                memory.set(key, value);
            }
        }
    } catch {
        // unreadable: start fresh
    }
}

function cached(key: string): CloudEval | null {
    restore();
    const hit = memory.get(key);
    if (!hit) return null;
    memory.delete(key); // most recently used goes last
    memory.set(key, hit);
    persist();
    return hit;
}

function remember(key: string, value: CloudEval) {
    restore();
    memory.delete(key);
    memory.set(key, value);
    persist();
}

// Saves the KEEP most recently used positions, oldest first (on a full store, fewer), once a
// burst of lookups has settled.
function persist() {
    if (saving || !storage()) return;
    saving = true;
    setTimeout(save, 1000);
}

function save() {
    saving = false;
    const store = storage();
    if (!store) return;
    let entries = [...memory].slice(-KEEP);
    while (entries.length) {
        try {
            store.setItem(STORAGE_KEY, JSON.stringify(entries));
            return;
        } catch {
            entries = entries.slice(Math.ceil(entries.length / 2)); // quota: keep the newer half
        }
    }
}
