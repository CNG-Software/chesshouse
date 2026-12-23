// THE Chess.com module: the only code on the website that talks to Chess.com ("Your games",
// docs/decisions/learning.md). It reads the public, keyless Published-Data API from the browser:
// the player's monthly archives, newest month first, ONE REQUEST AT A TIME (parallel requests
// get 429s; every request of this module waits its turn in one queue, whoever asked), until
// about 100 standard games are collected. A run can be abandoned through an AbortSignal. Each game is reduced to a GameInput
// (lib/game-insights.ts) at once; no PGN is kept.
//
// Requests carry no headers of ours. A browser can't set User-Agent, and any non-safelisted
// header (If-None-Match included) would make the request preflighted, which Chess.com's CORS
// support doesn't reliably answer. Refreshes stay cheap another way:
// - A finished month never changes, so its games are kept in localStorage (CACHE_KEY) and never
//   fetched again. After a run the cache keeps only the months that run used, so it can't grow. A month counts as finished FINAL_AFTER_DAYS into the next one, since the API
//   itself can lag 12-24 hours.
// - The archive list and the current month are fetched with `cache: "no-cache"`: the browser
//   revalidates its own copy with the ETag Chess.com sent, so an unchanged month costs a 304.
//
// Nothing here is learner state (that's lib/progress.ts); this is a disposable cache. It's
// dropped whenever another username is loaded.
import { movetext, resultOf, type Color, type GameInput } from "@/lib/game-insights";

// "Your games" is switched on by NEXT_PUBLIC_CHESSCOM_GAMES=1 (.env.example), off in production
// until Chess.com agrees in writing (docs/decisions/infra-tooling.md).
export const CHESSCOM_GAMES = process.env.NEXT_PUBLIC_CHESSCOM_GAMES === "1";

const API = "https://api.chess.com/pub/player";
const CACHE_KEY = "chesshouse.chesscom.cache.v1";
const FINAL_AFTER_DAYS = 2;
const RETRY_MS = 1000;
// Our longest line is 28 plies; the analysis never looks further, so games keep only their
// opening (a few more plies show where a game left the longest line).
const KEEP_PLIES = 32;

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

// The player's most recent standard games (`rules` "chess"; no variants), newest first, at most
// `max` of them. Once `signal` fires it stops at the next request and resolves to "aborted",
// leaving the cache as it was.
export async function loadGames(
    username: string,
    { max = 100, signal }: { max?: number; signal?: AbortSignal } = {},
): Promise<GameInput[] | ChessComError> {
    const name = username.trim().toLowerCase();
    if (!USERNAME.test(name)) return fail("not-found");
    const list = await get(`${API}/${name}/games/archives`, "no-cache", signal);
    if (isChessComError(list)) return list;
    const archives = readArchives(list);
    if (!archives) return fail("failed");

    const cached = readCache(name);
    const used: Cache = { player: name, months: {} }; // the finished months this run read
    const games: GameInput[] = [];
    // Newest month first; stop as soon as there are enough games.
    for (const url of [...archives].reverse()) {
        if (games.length >= max) break;
        if (signal?.aborted) return fail("aborted");
        let month = cached.months[url];
        if (!month) {
            const res = await get(url, "no-cache", signal);
            if (isChessComError(res)) {
                if (res.error === "aborted") return res;
                // A missing month shouldn't sink games already collected.
                if (games.length > 0 && res.error !== "busy") break;
                // Keep what this run fetched, without pruning: the next run picks up from it.
                writeCache({ player: name, months: { ...cached.months, ...used.months } });
                return res.error === "not-found" ? fail("failed") : res;
            }
            month = readMonth(res, name);
        }
        if (isFinal(url)) used.months[url] = month;
        games.push(...month);
    }
    if (signal?.aborted) return fail("aborted");
    writeCache(used);
    return games
        .sort((a, b) => (a.endTime < b.endTime ? 1 : a.endTime > b.endTime ? -1 : 0))
        .slice(0, max);
}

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

type Player = { username?: unknown; result?: unknown };
type RawGame = {
    url?: unknown;
    pgn?: unknown;
    end_time?: unknown;
    rules?: unknown;
    white?: Player;
    black?: Player;
};

function readArchives(json: unknown): string[] | null {
    const list = (json as { archives?: unknown } | null)?.archives;
    if (!Array.isArray(list)) return null;
    return list.filter((u): u is string => typeof u === "string" && u.startsWith(API));
}

function readMonth(json: unknown, name: string): GameInput[] {
    const list = (json as { games?: unknown } | null)?.games;
    if (!Array.isArray(list)) return [];
    const games: GameInput[] = [];
    for (const raw of list as RawGame[]) {
        const g = toGame(raw, name);
        if (g) games.push(g);
    }
    return games;
}

function toGame(g: RawGame, name: string): GameInput | null {
    if (g.rules !== "chess") return null;
    if (typeof g.url !== "string" || typeof g.pgn !== "string") return null;
    if (typeof g.end_time !== "number") return null;
    const color: Color | null = same(g.white?.username, name)
        ? "white"
        : same(g.black?.username, name)
          ? "black"
          : null;
    if (!color) return null;
    const code = g[color]?.result;
    if (typeof code !== "string") return null;
    return {
        id: g.url,
        endTime: new Date(g.end_time * 1000).toISOString(),
        color,
        result: resultOf(code),
        sans: movetext(g.pgn).slice(0, KEEP_PLIES),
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

// --- the finished-months cache ---

type Cache = { player: string; months: Record<string, GameInput[]> };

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
    const { player, months } = c as { player?: unknown; months?: unknown };
    if (typeof player !== "string") return false;
    if (typeof months !== "object" || months === null || Array.isArray(months)) return false;
    return Object.values(months).every((m) => Array.isArray(m) && m.every(isGame));
}

function isGame(g: unknown): g is GameInput {
    if (typeof g !== "object" || g === null) return false;
    const x = g as Record<string, unknown>;
    return (
        typeof x.id === "string" &&
        typeof x.endTime === "string" &&
        !Number.isNaN(Date.parse(x.endTime)) &&
        (x.color === "white" || x.color === "black") &&
        (x.result === "win" || x.result === "loss" || x.result === "draw") &&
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
