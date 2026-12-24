// THE Chess.com module: the only code on the website that talks to Chess.com ("Your games",
// docs/decisions/learning.md). It reads the public, keyless Published-Data API from the browser:
// the player's monthly archives, newest month first, until about 100 standard games are
// collected. Requests go ONE AT A TIME (parallel requests get 429s): every request of this
// module waits its turn in one queue, whoever asked. A run can be abandoned with an AbortSignal.
// Each game becomes a GameRecord at once; no PGN is kept.
//
// Requests carry no headers of ours. A browser can't set User-Agent, and any non-safelisted
// header (If-None-Match included) would make the request preflighted, which Chess.com's CORS
// support doesn't reliably answer. Refreshes stay cheap another way:
// - The cache (CACHE_KEY) holds exactly the last loaded window of games (at most `max`), by
//   month, so the page can paint them at once. Each month records whether it is complete (every
//   one of its games is in the window). A finished month never changes, so it isn't fetched
//   again when the cache has what the window needs from it: all of it, or at least as many games
//   as are still missing. A month counts as finished FINAL_AFTER_DAYS into the next one, since
//   the API itself can lag 12-24 hours. (The iPhone's ChessComClient.swift does the same.)
// - The archive list and the unfinished months are fetched with `cache: "no-cache"`: the browser
//   revalidates its own copy with the ETag Chess.com sent, so an unchanged month costs a 304.
//
// Nothing here is learner state (that's lib/progress.ts); this is a disposable cache, validated
// on read and dropped whenever another username is loaded.
import {
    movetext,
    resultOf,
    type Color,
    type GameInput,
    type GameResult,
} from "@/lib/game-insights";

// "Your games" is switched on by NEXT_PUBLIC_CHESSCOM_GAMES=1 (.env.example), off in production
// until Chess.com agrees in writing (docs/decisions/infra-tooling.md).
export const CHESSCOM_GAMES = process.env.NEXT_PUBLIC_CHESSCOM_GAMES === "1";

const API = "https://api.chess.com/pub/player";
const CACHE_KEY = "chesshouse.chesscom.cache.v1";
const FINAL_AFTER_DAYS = 2;
const RETRY_MS = 1000;
// A sanity bound on a stored game's length; real games stay far below it.
const MAX_PLIES = 1000;

// How a game ended, from the losing (or a drawing) side's result code.
export type GameHow =
    | "checkmate"
    | "resignation"
    | "time"
    | "abandonment"
    | "agreement"
    | "repetition"
    | "stalemate"
    | "insufficient"
    | "fifty-moves"
    | "other";

export type TimeClass = "bullet" | "blitz" | "rapid" | "daily" | "other";

export type GamePlayer = { name: string; rating: number | null };

// One finished standard game, from the learner's side.
export type GameRecord = {
    id: string; // the game's URL, as GameInput.id
    url: string; // where to open it on Chess.com
    endTime: string; // ISO-8601
    color: Color; // the learner's colour
    result: GameResult; // the learner's result
    how: GameHow;
    me: GamePlayer;
    opponent: GamePlayer;
    timeClass: TimeClass;
    sans: string[]; // every move, movetext(pgn)
};

export type ChessComError = {
    // "aborted": the caller's AbortSignal fired; nothing to show.
    error: "not-found" | "offline" | "busy" | "failed" | "aborted";
    message: string; // a plain sentence for the page
};

export function isChessComError(x: unknown): x is ChessComError {
    return typeof x === "object" && x !== null && "error" in x && "message" in x;
}

const ERRORS: Record<ChessComError["error"], string> = {
    "not-found": "Chess.com has no player with that username.",
    offline: "You're offline. Connect to the internet and try again.",
    busy: "Chess.com is busy. Try again in a minute.",
    failed: "Couldn't reach Chess.com. Try again later.",
    aborted: "Stopped.",
};

const fail = (error: ChessComError["error"]): ChessComError => ({ error, message: ERRORS[error] });

// Chess.com usernames are letters, digits, underscores and hyphens.
const USERNAME = /^[A-Za-z0-9_-]{1,50}$/;

// What the analysis (lib/game-insights.ts) needs from a record.
export function toInput(r: GameRecord): GameInput {
    return { id: r.id, endTime: r.endTime, color: r.color, result: r.result, sans: r.sans };
}

// Checks that a player exists before linking. Resolves to the username as typed (trimmed).
export async function checkUser(
    username: string,
    signal?: AbortSignal,
): Promise<{ username: string } | ChessComError> {
    const name = username.trim();
    if (!USERNAME.test(name)) return fail("not-found");
    const res = await get(`${API}/${name.toLowerCase()}`, "no-cache", signal);
    if (isChessComError(res)) return res;
    return { username: name };
}

// The games of the last load for this player, newest first (empty when there are none), for an
// instant first paint. Browser only.
export function cachedGames(username: string): GameRecord[] {
    return newestFirst(Object.values(readCache(key(username)).months).flatMap((m) => m.games));
}

// One game of the last load for this player, by id.
export function findGame(username: string, id: string): GameRecord | null {
    return cachedGames(username).find((g) => g.id === id) ?? null;
}

// The player's most recent standard games (`rules` "chess"; no variants), newest first, at most
// `max` of them. Once `signal` fires it stops at the next request and resolves to "aborted",
// leaving the cache as it was; so does any error.
export async function loadGames(
    username: string,
    { max = 100, signal }: { max?: number; signal?: AbortSignal } = {},
): Promise<GameRecord[] | ChessComError> {
    const name = key(username);
    if (!USERNAME.test(name)) return fail("not-found");
    const list = await get(`${API}/${name}/games/archives`, "no-cache", signal);
    if (isChessComError(list)) return list;
    const archives = readArchives(list);
    if (!archives) return fail("failed");

    const cached = readCache(name);
    const months: Record<string, CachedMonth> = {}; // this run's months, by archive URL
    let count = 0;
    // Newest month first; stop as soon as there are enough games.
    for (const url of [...archives].reverse()) {
        const need = max - count;
        if (need <= 0) break;
        if (signal?.aborted) return fail("aborted");
        const kept = cached.months[url];
        let month: CachedMonth;
        if (kept && isFinal(url) && (kept.complete || kept.games.length >= need)) {
            // A finished month doesn't change, and the cache has the games the window needs.
            month = kept;
        } else {
            const res = await get(url, "no-cache", signal);
            if (isChessComError(res)) {
                if (res.error === "aborted") return res;
                // A missing month shouldn't sink games already collected.
                if (count > 0 && res.error !== "busy") break;
                return res.error === "not-found" ? fail("failed") : res;
            }
            month = { complete: true, games: readMonth(res, name) };
        }
        months[url] = month;
        count += month.games.length;
    }
    if (signal?.aborted) return fail("aborted");

    // The window: the newest `max` games. A month that loses games to it is no longer complete.
    const games = newestFirst(Object.values(months).flatMap((m) => m.games)).slice(0, max);
    const inWindow = new Set(games.map((g) => g.id));
    const window: Record<string, CachedMonth> = {};
    for (const [url, month] of Object.entries(months)) {
        const kept = month.games.filter((g) => inWindow.has(g.id));
        if (kept.length === 0) continue;
        window[url] = {
            complete: month.complete && kept.length === month.games.length,
            games: kept,
        };
    }
    writeCache({ player: name, months: window });
    return games;
}

const key = (username: string) => username.trim().toLowerCase();

const newestFirst = (games: GameRecord[]) =>
    games.sort((a, b) => (a.endTime < b.endTime ? 1 : a.endTime > b.endTime ? -1 : 0));

// --- requests ---

// Every request of this module, in one line: a request starts only when the one before it has
// settled (retry included), so two runs, or a link check during a run, never overlap.
let queue: Promise<unknown> = Promise.resolve();

function get(url: string, cache: RequestCache, signal?: AbortSignal): Promise<unknown> {
    const next = queue.then(() => request(url, cache, signal));
    queue = next.catch(() => undefined);
    return next;
}

// One GET, retried once after a second if the network (or a CORS failure, which looks the same)
// lets it down, or on a server error. Resolves to the parsed JSON, or an error.
async function request(url: string, cache: RequestCache, signal?: AbortSignal): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
        if (signal?.aborted) return fail("aborted");
        let res: Response;
        try {
            res = await fetch(url, { cache, signal });
        } catch {
            if (signal?.aborted) return fail("aborted");
            if (typeof navigator !== "undefined" && navigator.onLine === false) {
                return fail("offline");
            }
            if (attempt === 0) {
                await new Promise((r) => setTimeout(r, RETRY_MS));
                continue;
            }
            return fail("failed");
        }
        if (res.status === 404 || res.status === 410) return fail("not-found");
        if (res.status === 429) return fail("busy");
        if (!res.ok) {
            if (res.status >= 500 && attempt === 0) {
                await new Promise((r) => setTimeout(r, RETRY_MS));
                continue;
            }
            return fail("failed");
        }
        try {
            return (await res.json()) as unknown;
        } catch {
            return signal?.aborted ? fail("aborted") : fail("failed");
        }
    }
}

// --- the API's shapes, read defensively ---

type Player = { username?: unknown; result?: unknown; rating?: unknown };
type RawGame = {
    url?: unknown;
    pgn?: unknown;
    end_time?: unknown;
    rules?: unknown;
    time_class?: unknown;
    white?: Player;
    black?: Player;
};

function readArchives(json: unknown): string[] | null {
    const list = (json as { archives?: unknown } | null)?.archives;
    if (!Array.isArray(list)) return null;
    return list.filter((u): u is string => typeof u === "string" && u.startsWith(API));
}

function readMonth(json: unknown, name: string): GameRecord[] {
    const list = (json as { games?: unknown } | null)?.games;
    if (!Array.isArray(list)) return [];
    const games: GameRecord[] = [];
    for (const raw of list as RawGame[]) {
        const g = toRecord(raw, name);
        if (g) games.push(g);
    }
    return games;
}

function toRecord(g: RawGame, name: string): GameRecord | null {
    if (g.rules !== "chess") return null;
    if (typeof g.url !== "string" || typeof g.pgn !== "string") return null;
    if (typeof g.end_time !== "number") return null;
    const color: Color | null = same(g.white?.username, name)
        ? "white"
        : same(g.black?.username, name)
          ? "black"
          : null;
    if (!color) return null;
    const me = color === "white" ? g.white : g.black;
    const opp = color === "white" ? g.black : g.white;
    if (typeof me?.result !== "string") return null;
    const result = resultOf(me.result);
    // The code that says how it ended is the loser's ("checkmated", "timeout"); the winner's is
    // just "win". On a draw both sides carry the draw code.
    const code = result === "win" ? opp?.result : me.result;
    return {
        id: g.url,
        url: g.url,
        endTime: new Date(g.end_time * 1000).toISOString(),
        color,
        result,
        how: (typeof code === "string" && HOW[code]) || "other",
        me: player(me, name),
        opponent: player(opp, "Opponent"),
        timeClass: TIME_CLASSES.has(g.time_class as TimeClass)
            ? (g.time_class as TimeClass)
            : "other",
        sans: movetext(g.pgn).slice(0, MAX_PLIES),
    };
}

const HOW: Partial<Record<string, GameHow>> = {
    checkmated: "checkmate",
    resigned: "resignation",
    timeout: "time",
    abandoned: "abandonment",
    agreed: "agreement",
    repetition: "repetition",
    stalemate: "stalemate",
    insufficient: "insufficient",
    timevsinsufficient: "insufficient",
    "50move": "fifty-moves",
};
const HOWS = new Set<string>([...Object.values(HOW), "other"] as string[]);

const TIME_CLASSES = new Set<TimeClass>(["bullet", "blitz", "rapid", "daily"]);

function player(p: Player | undefined, fallback: string): GamePlayer {
    return {
        name: typeof p?.username === "string" && p.username ? p.username : fallback,
        rating: typeof p?.rating === "number" && Number.isFinite(p.rating) ? p.rating : null,
    };
}

const same = (a: unknown, name: string) => typeof a === "string" && a.toLowerCase() === name;

// An archive URL ends in /YYYY/MM. It is final once the next month is FINAL_AFTER_DAYS old.
function isFinal(url: string, now = new Date()): boolean {
    const m = /\/(\d{4})\/(\d{2})$/.exec(url);
    if (!m) return false;
    const next = Date.UTC(Number(m[1]), Number(m[2]), 1); // month is 1-based, so this is +1
    return now.getTime() >= next + FINAL_AFTER_DAYS * 86_400_000;
}

// --- the cache ---

// One month's games in the window; `complete` when every game of the month is there.
type CachedMonth = { complete: boolean; games: GameRecord[] };

type Cache = {
    player: string; // lowercased username
    months: Record<string, CachedMonth>; // the last loaded window, by archive URL
};

// The cache for `player`, or an empty one if it's missing, someone else's or malformed.
function readCache(player: string): Cache {
    try {
        const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null") as unknown;
        if (isCache(c) && c.player === player) return c;
    } catch {
        // junk or no storage: start fresh
    }
    return { player, months: {} };
}

function isCache(c: unknown): c is Cache {
    if (typeof c !== "object" || c === null) return false;
    const { player, months } = c as Record<string, unknown>;
    if (typeof player !== "string") return false;
    if (typeof months !== "object" || months === null || Array.isArray(months)) return false;
    return Object.values(months).every((m) => {
        if (typeof m !== "object" || m === null) return false;
        const { complete, games } = m as Record<string, unknown>;
        return typeof complete === "boolean" && Array.isArray(games) && games.every(isRecord);
    });
}

function isPlayer(p: unknown): p is GamePlayer {
    if (typeof p !== "object" || p === null) return false;
    const { name, rating } = p as Record<string, unknown>;
    return typeof name === "string" && (rating === null || typeof rating === "number");
}

function isRecord(g: unknown): g is GameRecord {
    if (typeof g !== "object" || g === null) return false;
    const x = g as Record<string, unknown>;
    return (
        typeof x.id === "string" &&
        typeof x.url === "string" &&
        typeof x.endTime === "string" &&
        !Number.isNaN(Date.parse(x.endTime)) &&
        (x.color === "white" || x.color === "black") &&
        (x.result === "win" || x.result === "loss" || x.result === "draw") &&
        typeof x.how === "string" &&
        HOWS.has(x.how) &&
        (x.timeClass === "other" || TIME_CLASSES.has(x.timeClass as TimeClass)) &&
        isPlayer(x.me) &&
        isPlayer(x.opponent) &&
        Array.isArray(x.sans) &&
        x.sans.every((s) => typeof s === "string")
    );
}

function writeCache(cache: Cache): void {
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch {
        // Full or unavailable storage only costs a refetch next time.
        try {
            localStorage.removeItem(CACHE_KEY);
        } catch {
            // nothing to do
        }
    }
}
