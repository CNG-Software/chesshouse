// THE Chess.com module: the only code on the website that talks to Chess.com ("Your games",
// docs/decisions/learning.md). It reads the public, keyless Published-Data API from the browser:
// the player's list of monthly archives, then EVERY month, newest first, in the background
// (loadAllGames), so the page can show the whole history. Requests go ONE AT A TIME (parallel
// requests get 429s): every request of this module waits its turn in one queue, whoever asked.
// A run is stopped with an AbortSignal (leaving the page); the next run resumes from the cache.
// Each game becomes a GameRecord at once; no PGN is kept.
//
// Requests carry no headers of ours. A browser can't set User-Agent, and any non-safelisted
// header (If-None-Match included) would make the request preflighted, which Chess.com's CORS
// support doesn't reliably answer. Refreshes stay cheap another way:
// - The cache is IndexedDB (db "chesshouse", store "chesscom-months", keyed by player and
//   archive URL; docs/decisions/infra-tooling.md): one entry per month, records only. A finished
//   month (FINAL_AFTER_DAYS into the next one, since the API itself can lag 12-24 hours) never
//   changes, so once it is fully read it is never fetched again. The current month is stored
//   too, for an instant first paint, but marked unfinished and always fetched again. Entries are
//   validated on read; another player's entries are dropped when a player loads. Without
//   IndexedDB (private modes) nothing is cached and every run reads everything again.
// - The archive list and the unfinished months are fetched with `cache: "no-cache"`: the browser
//   revalidates its own copy with the ETag Chess.com sent, so an unchanged month costs a 304.
// - The months read this session are also kept in memory, so the viewer finds a game at once.
// - The v1.03 localStorage cache (LEGACY_KEY) seeds the store once and is then removed.
// The iPhone's ChessComClient.swift does the same.
//
// Nothing here is learner state (that's lib/progress.ts); this is a disposable cache.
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

// How many of the newest games "What to work on" analyses (toInput on them).
export const RECENT_GAMES = 100;

// A run's progress, after the archive list and after each month it fetched.
export type LoadProgress = {
    games: GameRecord[]; // every game known so far (this run's months and the cache's), newest first
    oldest: string | null; // the oldest month among them, "YYYY-MM"; null while there are none
    // How many of the newest games this run has confirmed (fetched, or a finished cached month):
    // once it reaches RECENT_GAMES, or `done`, the newest RECENT_GAMES games are final.
    checked: number;
    done: boolean; // every month has been read
};

// Every cached game of this player, newest first (empty when there are none), for an instant
// first paint. Browser only; resolves to [] when nothing can be read.
export async function cachedGames(username: string): Promise<GameRecord[]> {
    const months = await monthsOf(key(username));
    return newestFirst([...months.values()].flatMap((m) => m.games));
}

// One game of this player from the cache (or this session's loads), by id; null when it isn't
// there. The viewer then runs loadAllGames until it shows up.
export async function findGame(username: string, id: string): Promise<GameRecord | null> {
    for (const m of (await monthsOf(key(username))).values()) {
        const g = m.games.find((x) => x.id === id);
        if (g) return g;
    }
    return null;
}

// The player's whole history of standard games (`rules` "chess"; no variants), newest first.
// Months are read newest to oldest, one request at a time; a finished month already in the
// cache isn't fetched again. `onProgress` hears after the archive list and after each fetched
// month. Once `signal` fires it stops before the next request and resolves to "aborted"; what it
// had read stays cached, so the next run resumes there. A month Chess.com no longer has is
// skipped; any other error stops the run and is returned (the games so far went to onProgress).
export async function loadAllGames(
    username: string,
    { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: LoadProgress) => void } = {},
): Promise<GameRecord[] | ChessComError> {
    const name = key(username);
    if (!USERNAME.test(name)) return fail("not-found");
    const cached = await monthsOf(name);
    if (signal?.aborted) return fail("aborted");
    const list = await get(`${API}/${name}/games/archives`, "no-cache", signal);
    if (isChessComError(list)) return list;
    const archives = readArchives(list);
    if (!archives) return fail("failed");
    // An empty list while the cache has months is a glitch, not a deleted history: keep the
    // cache (and what the page shows) and say so.
    if (archives.length === 0 && cached.size > 0) {
        return {
            error: "failed",
            message: "Couldn't read your games from Chess.com. Try again later.",
        };
    }

    // What the run knows: the cache, limited to the months Chess.com still lists.
    const listed = new Set(archives);
    for (const url of [...cached.keys()]) if (!listed.has(url)) cached.delete(url);
    let checked = 0;
    const report = (done: boolean) => {
        if (!onProgress) return;
        const games = newestFirst([...cached.values()].flatMap((m) => m.games));
        const months = [...cached.entries()].filter(([, m]) => m.games.length > 0);
        const oldest = months.reduce<string | null>((o, [u]) => {
            const m = monthOf(u);
            return m && (o === null || m < o) ? m : o;
        }, null);
        onProgress({ games, oldest, checked, done });
    };
    report(false);

    for (const url of [...archives].reverse()) {
        if (signal?.aborted) return fail("aborted");
        const kept = cached.get(url);
        if (kept?.final) {
            checked += kept.games.length;
            continue;
        }
        const res = await get(url, "no-cache", signal);
        if (isChessComError(res)) {
            if (res.error === "not-found") continue; // a month gone from Chess.com
            return res;
        }
        const month: Month = { final: isFinal(url), games: readMonth(res, name) };
        cached.set(url, month);
        void putMonth(name, url, month);
        checked += month.games.length;
        report(false);
    }
    if (signal?.aborted) return fail("aborted");
    report(true);
    return newestFirst([...cached.values()].flatMap((m) => m.games));
}

const key = (username: string) => username.trim().toLowerCase();

const newestFirst = (games: GameRecord[]) =>
    games.sort((a, b) => (a.endTime < b.endTime ? 1 : a.endTime > b.endTime ? -1 : 0));

// "YYYY-MM" from an archive URL (…/games/YYYY/MM), or null.
function monthOf(url: string): string | null {
    const m = /\/(\d{4})\/(\d{2})$/.exec(url);
    return m ? `${m[1]}-${m[2]}` : null;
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

// One month's games. `final`: the month is finished and was read whole, so it is never fetched
// again; otherwise it is only there for the first paint.
type Month = { final: boolean; games: GameRecord[] };

// What IndexedDB holds per month, under the key `${player}\n${url}`.
type Stored = { v: 1; player: string; url: string; final: boolean; games: GameRecord[] };

const DB_NAME = "chesshouse";
const STORE = "chesscom-months";
const LEGACY_KEY = "chesshouse.chesscom.cache.v1";

// This session's months for one player, by archive URL: the cache once read, plus every month
// loaded since. Another player replaces it.
let memory: { player: string; months: Promise<Map<string, Month>> } | null = null;

// The months known for `player`: read from IndexedDB once per session (after dropping other
// players' entries and seeding from the legacy cache), then kept in memory. The map is shared
// and live: loadAllGames adds to it.
function monthsOf(player: string): Promise<Map<string, Month>> {
    if (memory?.player !== player) {
        memory = { player, months: readMonths(player) };
    }
    return memory.months;
}

async function readMonths(player: string): Promise<Map<string, Month>> {
    const months = new Map<string, Month>();
    if (typeof window === "undefined") return months;
    await seedFromLegacy(player);
    const db = await openDb();
    if (!db) return months;
    const prefix = `${player}\n`;
    try {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            const store = tx.objectStore(STORE);
            const req = store.openCursor();
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) return;
                const k = cursor.key;
                const v = cursor.value as unknown;
                if (typeof k === "string" && k.startsWith(prefix) && isStored(v, player)) {
                    months.set(v.url, { final: v.final, games: v.games });
                } else {
                    cursor.delete(); // another player's, or junk
                }
                cursor.continue();
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } catch {
        // An unreadable store only costs a refetch.
        months.clear();
    }
    return months;
}

// Stores one month; failures (quota, no IndexedDB) only cost a refetch next time.
async function putMonth(player: string, url: string, month: Month): Promise<void> {
    const db = await openDb();
    if (!db) return;
    const value: Stored = { v: 1, player, url, final: month.final, games: month.games };
    try {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).put(value, `${player}\n${url}`);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } catch {
        // nothing to do
    }
}

let dbOpen: Promise<IDBDatabase | null> | null = null;

// The database, or null when IndexedDB is missing or refuses (some private modes).
function openDb(): Promise<IDBDatabase | null> {
    dbOpen ??= new Promise<IDBDatabase | null>((resolve) => {
        try {
            if (typeof indexedDB === "undefined") return resolve(null);
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains(STORE)) {
                    req.result.createObjectStore(STORE);
                }
            };
            req.onsuccess = () => {
                const db = req.result;
                // A newer tab upgrading the database: let it, and open again next time.
                db.onversionchange = () => {
                    db.close();
                    dbOpen = null;
                };
                resolve(db);
            };
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
    return dbOpen;
}

// The v1.03 cache held the last ~100 games in localStorage. Its finished, complete months go
// into IndexedDB for this player; then it is removed, whoever it belonged to.
async function seedFromLegacy(player: string): Promise<void> {
    let raw: string | null;
    try {
        raw = localStorage.getItem(LEGACY_KEY);
    } catch {
        return;
    }
    if (raw === null) return;
    try {
        const c = JSON.parse(raw) as unknown;
        if (isLegacy(c) && c.player === player) {
            for (const [url, m] of Object.entries(c.months)) {
                if (m.complete && isFinal(url) && url.startsWith(`${API}/${player}/games/`)) {
                    await putMonth(player, url, { final: true, games: m.games });
                }
            }
        }
    } catch {
        // junk: drop it
    }
    try {
        localStorage.removeItem(LEGACY_KEY);
    } catch {
        // nothing to do
    }
}

function isStored(v: unknown, player: string): v is Stored {
    if (typeof v !== "object" || v === null) return false;
    const x = v as Record<string, unknown>;
    return (
        x.v === 1 &&
        x.player === player &&
        typeof x.url === "string" &&
        x.url.startsWith(`${API}/${player}/games/`) &&
        typeof x.final === "boolean" &&
        Array.isArray(x.games) &&
        x.games.every(isRecord)
    );
}

type Legacy = {
    player: string;
    months: Record<string, { complete: boolean; games: GameRecord[] }>;
};

function isLegacy(c: unknown): c is Legacy {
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
        x.sans.length <= MAX_PLIES &&
        x.sans.every((s) => typeof s === "string")
    );
}
