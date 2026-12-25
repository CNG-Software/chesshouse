"use client";

// "Your games": the learner links a Chess.com username, and the page reads their whole public
// history (lib/chesscom.ts), compares the games with our lines as SAN text
// (lib/game-insights.ts) and shows two things: what to work on, opening by opening (the newest
// RECENT_GAMES games), and every game, 20 to a page with filters, each opening in the game
// viewer (game-viewer.tsx). Holes seen in at least two games become trouble spots (progress.ts
// addGameHoles), once each: `through` remembers the newest game already counted.
//
// Cached first: the cached games paint at once, then the background load reads the months that
// are new or unfinished, newest first, one request at a time; leaving the page stops it and the
// next visit resumes from the cache. Each game also gets its Lichess opening name (the deepest
// named catalog position in its first NAME_PLIES plies, lib/opening-names.ts), lazily: the page
// on screen first, then the rest in idle time, memoised by game id. The page and the filters
// live in the address (?page=3&result=losses&color=black&time=blitz&opening=…&lesson=…), read
// after mount and written with history.replaceState, so Back from a game lands where it left.
// The lines come from the static /data/book route and the names from /data/catalog, so no lesson
// or catalog data ships in this bundle. Progress is empty on the server and the first render,
// so everything that depends on the link renders after mount.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    count,
    gameHref,
    loadBook,
    moveNo,
    Numbered,
    resultWords,
    timeClassWord,
    whenPlayed,
    withRating,
} from "@/components/review/game-text";
import {
    cachedGames,
    checkUser,
    isChessComError,
    loadAllGames,
    RECENT_GAMES,
    toInput,
    type GameRecord,
    type TimeClass,
} from "@/lib/chesscom";
import {
    newHoleSpots,
    RECENT,
    summarise,
    verdict,
    type BookLine,
    type GameVerdict,
    type Hole,
    type OpeningInsight,
    type OpponentExit,
    type Summary,
} from "@/lib/game-insights";
import { replay, type ReplayPly } from "@/lib/game-replay";
import { familyOf, loadNames, openingOf, type NameMap } from "@/lib/opening-names";
import {
    addGameHoles,
    linkChessCom,
    readProgress,
    troubleSpots,
    useProgress,
    type ProgressState,
} from "@/lib/progress";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

// What "What to work on" shows: the newest RECENT_GAMES games, analysed.
type Data = {
    summary: Summary;
};

// The load's state, shown in one quiet status line above whatever is on the page.
type Status =
    | { kind: "loading"; games: number; oldest: string | null }
    | { kind: "done"; games: number; marked: Marked }
    | { kind: "error"; message: string; games: number; oldest: string | null }
    | { kind: "empty" };

// What adding the holes changed in Review: spots that are new, and spots already there that got
// another miss. Counted from the trouble spots themselves, since progress.ts decides which holes
// land (only on lines the learner has studied).
type Marked = { added: number; again: number };

// The list's page and filters, mirrored in the address.
type Result = "all" | "wins" | "losses" | "draws" | "left";
type ColorFilter = "any" | "white" | "black";
type TimeFilter = "any" | Exclude<TimeClass, "other">;
type Query = {
    page: number; // 1-based
    result: Result;
    color: ColorFilter;
    time: TimeFilter;
    opening: string | null; // a Lichess family ("Sicilian Defense")
    lesson: string | null; // one of our openings, by slug ("See these 4 games")
};

const RESULTS: { id: Result; label: string }[] = [
    { id: "all", label: "All" },
    { id: "wins", label: "Wins" },
    { id: "losses", label: "Losses" },
    { id: "draws", label: "Draws" },
    { id: "left", label: "Left the line" },
];
const COLORS: { id: ColorFilter; label: string }[] = [
    { id: "any", label: "Any" },
    { id: "white", label: "White" },
    { id: "black", label: "Black" },
];
const TIMES: { id: TimeFilter; label: string }[] = [
    { id: "any", label: "Any" },
    { id: "bullet", label: "Bullet" },
    { id: "blitz", label: "Blitz" },
    { id: "rapid", label: "Rapid" },
    { id: "daily", label: "Daily" },
];
const PAGE = 20;
// A game's name is the deepest named position in its first NAME_PLIES plies.
const NAME_PLIES = 36;
const DEFAULT_QUERY: Query = {
    page: 1,
    result: "all",
    color: "any",
    time: "any",
    opening: null,
    lesson: null,
};

// The Lichess name of each game, by id (null: no named position). Kept for the session, so the
// list is named at once when the learner comes back from a game.
const gameNames = new Map<string, string | null>();

export function YourGames() {
    const progress = useProgress();
    const now = useNow();
    const username = progress.chesscom?.username ?? null;

    if (!now) return null;
    if (!username) return <LinkForm />;
    return <Linked key={username.toLowerCase()} username={username} />;
}

function LinkForm() {
    const [name, setName] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const check = useRef<AbortController | null>(null);

    useEffect(() => () => check.current?.abort(), []);

    async function link(e: React.FormEvent) {
        e.preventDefault();
        if (busy || !name.trim()) return;
        check.current?.abort();
        const ctrl = (check.current = new AbortController());
        setBusy(true);
        setError(null);
        const res = await checkUser(name, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setBusy(false);
        if (isChessComError(res)) {
            setError(res.message);
            return;
        }
        linkChessCom(res.username);
    }

    return (
        <section className="max-w-xl animate-fade-in">
            <p className="font-serif text-xl leading-relaxed text-foreground/85">
                Chesshouse reads your public Chess.com games and shows where you leave the lines
                you&apos;ve learned.
            </p>
            <form onSubmit={link} className="mt-8 grid gap-3">
                <label htmlFor="chesscom-username" className="text-sm text-muted-foreground">
                    Chess.com username
                </label>
                <div className="flex flex-wrap gap-2">
                    <Input
                        id="chesscom-username"
                        name="username"
                        type="text"
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={name}
                        readOnly={busy}
                        onChange={(e) => setName(e.target.value)}
                        className="w-64 max-sm:h-11"
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? "chesscom-error" : undefined}
                    />
                    <Button type="submit" disabled={busy || !name.trim()} className="max-sm:h-11">
                        {busy ? "Checking…" : "Link"}
                    </Button>
                </div>
                <p
                    id="chesscom-error"
                    className="text-sm text-destructive empty:hidden"
                    aria-live="polite"
                >
                    {error}
                </p>
            </form>
        </section>
    );
}

function Linked({ username }: { username: string }) {
    const [book, setBook] = useState<BookLine[] | null>(null);
    const [games, setGames] = useState<GameRecord[]>([]);
    const [status, setStatus] = useState<Status>({ kind: "loading", games: 0, oldest: null });
    const [confirming, setConfirming] = useState(false);
    // Linked renders only in the browser, after mount (YourGames waits for useNow).
    const [query, setQuery] = useState<Query>(readQuery);
    // undefined while loading; null when the catalog couldn't be loaded.
    const [names, setNames] = useState<NameMap | null | undefined>(undefined);
    // Bumped whenever more games have been named, to draw them.
    const [, setNamed] = useState(0);
    const listHeading = useRef<HTMLHeadingElement>(null);
    // Each game's verdict against the book, by id: the book doesn't change, so a game is only
    // analysed once however many times the list grows.
    const verdictCache = useRef(new Map<string, GameVerdict>());
    // The run in flight. A new run (Refresh) aborts it, and so does unmounting: navigating away,
    // unlinking, or StrictMode's second mount.
    const run = useRef<AbortController | null>(null);

    const refresh = useCallback(async () => {
        run.current?.abort();
        const ctrl = (run.current = new AbortController());
        const { signal } = ctrl;
        setStatus((s) => ({
            kind: "loading",
            games: s.kind === "empty" ? 0 : s.games,
            oldest: s.kind === "loading" || s.kind === "error" ? s.oldest : null,
        }));
        try {
            let lines: BookLine[];
            try {
                lines = await loadBook();
            } catch {
                if (!signal.aborted) {
                    setStatus({
                        kind: "error",
                        message: "Couldn't load the lessons. Check your connection and try again.",
                        games: 0,
                        oldest: null,
                    });
                }
                return;
            }
            if (signal.aborted) return;
            setBook(lines);
            // Paint the cached games straight away, while Chess.com is asked for the rest.
            const cached = await cachedGames(username);
            if (signal.aborted) return;
            if (cached.length > 0) {
                setGames(cached);
                // Until the load reports, count what the cache already shows.
                setStatus((s) =>
                    s.kind === "loading" && s.games === 0
                        ? {
                              kind: "loading",
                              games: cached.length,
                              oldest: cached[cached.length - 1]!.endTime.slice(0, 7),
                          }
                        : s,
                );
            }

            // The holes are added once per run, as soon as the newest RECENT_GAMES are final.
            let marked: Marked = { added: 0, again: 0 };
            let holesDone = false;
            const res = await loadAllGames(username, {
                signal,
                onProgress: (p) => {
                    if (signal.aborted) return;
                    setGames(p.games);
                    setStatus({ kind: "loading", games: p.games.length, oldest: p.oldest });
                    if (!holesDone && p.games.length > 0 && (p.checked >= RECENT_GAMES || p.done)) {
                        holesDone = true;
                        const recent = p.games.slice(0, RECENT_GAMES);
                        const verdicts = recent.map((g) =>
                            verdictOf(verdictCache.current, g, lines),
                        );
                        marked = addHoles(username, recent, verdicts, lines);
                    }
                },
            });
            if (signal.aborted) return;
            if (isChessComError(res)) {
                setStatus((s) => ({
                    kind: "error",
                    message: res.message,
                    games: s.kind === "empty" ? 0 : s.games,
                    oldest: s.kind === "loading" || s.kind === "error" ? s.oldest : null,
                }));
                return;
            }
            setGames(res);
            setStatus(
                res.length === 0 ? { kind: "empty" } : { kind: "done", games: res.length, marked },
            );
        } catch {
            if (!signal.aborted) {
                setStatus({
                    kind: "error",
                    message: "Something went wrong reading your games. Try again.",
                    games: 0,
                    oldest: null,
                });
            }
        }
    }, [username]);

    useEffect(() => {
        void refresh();
        return () => run.current?.abort();
    }, [refresh]);

    useEffect(() => {
        let live = true;
        loadNames()
            .then((n) => live && setNames(n))
            .catch(() => live && setNames(null));
        return () => {
            live = false;
        };
    }, []);

    // The address follows the page and the filters.
    useEffect(() => {
        writeQuery(query);
    }, [query]);

    const verdicts = useMemo(() => {
        const map = new Map<string, GameVerdict>();
        if (book) for (const g of games) map.set(g.id, verdictOf(verdictCache.current, g, book));
        return map;
    }, [games, book]);

    const data = useMemo<Data | null>(() => {
        if (!book || games.length === 0) return null;
        const recent = games.slice(0, RECENT_GAMES).map((g) => verdicts.get(g.id)!);
        return { summary: summarise(recent, book) };
    }, [games, book, verdicts]);

    const openings = useMemo(() => new Map((book ?? []).map((l) => [l.slug, l.opening])), [book]);

    // The games the filters let through, and the page of them on screen.
    const filtered = games.filter((g) => matches(g, query, verdicts.get(g.id)));
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
    const page = Math.min(Math.max(1, query.page), pages);
    const onPage = filtered.slice((page - 1) * PAGE, page * PAGE);
    const pageIds = onPage.map((g) => g.id).join("\n");
    // Each game's link carries the list's address, for "Back to your games".
    const listSearch = queryString({ ...query, page });

    // Once everything is loaded, a page past the end is written back as the last page.
    const done = status.kind === "done";
    useEffect(() => {
        if (done && query.page !== page) setQuery((q) => ({ ...q, page }));
    }, [done, page, query.page]);

    // Naming: the page on screen at once, then everything else in idle time.
    useEffect(() => {
        if (!names) return;
        const visible = new Set(pageIds.split("\n"));
        const todo = [
            ...games.filter((g) => visible.has(g.id)),
            ...games.filter((g) => !visible.has(g.id)),
        ].filter((g) => !gameNames.has(g.id));
        if (todo.length === 0) return;
        let i = 0;
        for (; i < todo.length && visible.has(todo[i]!.id); i++) {
            gameNames.set(todo[i]!.id, nameGame(names, todo[i]!));
        }
        if (i > 0) setNamed((n) => n + 1);
        let cancel = () => {};
        const step = (deadline?: IdleDeadline) => {
            const until = performance.now() + Math.max(8, deadline?.timeRemaining() ?? 12);
            let done = 0;
            while (i < todo.length && (done < 4 || performance.now() < until)) {
                const g = todo[i++]!;
                if (!gameNames.has(g.id)) gameNames.set(g.id, nameGame(names, g));
                done++;
            }
            setNamed((n) => n + 1);
            if (i < todo.length) cancel = idle(step);
        };
        if (i < todo.length) cancel = idle(step);
        return () => cancel();
    }, [names, games, pageIds]);

    // The Opening filter's choices: the families named so far, most common first.
    const families = new Map<string, number>();
    for (const g of games) {
        const n = gameNames.get(g.id);
        if (n) families.set(familyOf(n), (families.get(familyOf(n)) ?? 0) + 1);
    }
    const familyList = [...families.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));
    const naming = names !== null && games.some((g) => !gameNames.has(g.id));

    // A filter change starts again from the first page.
    const filter = (change: Partial<Omit<Query, "page">>) =>
        setQuery((q) => ({ ...q, ...change, page: 1 }));

    function goPage(p: number) {
        setQuery((q) => ({ ...q, page: Math.min(Math.max(1, p), pages) }));
        requestAnimationFrame(() => {
            const h = listHeading.current;
            if (h && h.getBoundingClientRect().top < 0) scrollTo(h, false);
        });
    }

    // "See these 4 games": every game in one of our openings, scrolled into view.
    function seeOpening(slug: string) {
        setQuery({ ...DEFAULT_QUERY, lesson: slug });
        requestAnimationFrame(() => {
            const h = listHeading.current;
            if (h) scrollTo(h, true);
        });
    }

    return (
        <section className="animate-fade-in">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="mr-auto text-muted-foreground">
                    Your Chess.com games, as <span className="text-foreground">{username}</span>
                </p>
                <div className="flex gap-2">
                    <Button
                        variant="secondary"
                        onClick={() => void refresh()}
                        disabled={status.kind === "loading"}
                        className="max-sm:h-11"
                    >
                        Refresh
                    </Button>
                    <Button
                        variant="ghost"
                        onClick={() => setConfirming(true)}
                        disabled={confirming}
                        className="max-sm:h-11"
                    >
                        Unlink
                    </Button>
                </div>
            </div>
            {confirming && (
                <div
                    role="alertdialog"
                    aria-labelledby="unlink-question"
                    className="mt-4 max-w-xl rounded-lg border border-border bg-card p-4"
                >
                    <p id="unlink-question">
                        Unlink {username}? Trouble spots already added to Review stay.
                    </p>
                    <div className="mt-3 flex gap-2">
                        <Button
                            variant="destructive"
                            onClick={() => linkChessCom(null)}
                            className="max-sm:h-11"
                            autoFocus
                        >
                            Unlink
                        </Button>
                        <Button
                            variant="ghost"
                            onClick={() => setConfirming(false)}
                            className="max-sm:h-11"
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            )}
            <StatusLine status={status} hasData={games.length > 0} />
            {data && (
                <>
                    <WorkOn data={data} onSee={seeOpening} />
                    <AllGames
                        total={games.length}
                        filtered={filtered.length}
                        shown={onPage}
                        listSearch={listSearch}
                        page={page}
                        pages={pages}
                        query={query}
                        lessonName={query.lesson ? (openings.get(query.lesson) ?? null) : null}
                        families={familyList}
                        naming={naming}
                        verdicts={verdicts}
                        openings={openings}
                        headingRef={listHeading}
                        onFilter={filter}
                        onPage={goPage}
                    />
                </>
            )}
        </section>
    );
}

function verdictOf(cache: Map<string, GameVerdict>, g: GameRecord, book: BookLine[]): GameVerdict {
    let v = cache.get(g.id);
    if (!v) {
        v = verdict(toInput(g), book);
        cache.set(g.id, v);
    }
    return v;
}

// The game's Lichess name: the deepest named position in its first NAME_PLIES plies.
function nameGame(names: NameMap, g: GameRecord): string | null {
    try {
        const plies: ReplayPly[] | null = replay(g.sans.slice(0, NAME_PLIES));
        return plies ? (openingOf(names, plies, NAME_PLIES)?.name ?? null) : null;
    } catch {
        return null;
    }
}

function matches(g: GameRecord, q: Query, v: GameVerdict | undefined): boolean {
    if (q.lesson && v?.slug !== q.lesson) return false;
    if (q.color !== "any" && g.color !== q.color) return false;
    if (q.time !== "any" && g.timeClass !== q.time) return false;
    if (q.opening) {
        const name = gameNames.get(g.id);
        if (!name || familyOf(name) !== q.opening) return false;
    }
    switch (q.result) {
        case "wins":
            return g.result === "win";
        case "losses":
            return g.result === "loss";
        case "draws":
            return g.result === "draw";
        case "left":
            return v?.leftBy === "you";
        default:
            return true;
    }
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// Runs `fn` when the browser is idle (or soon, where requestIdleCallback is missing); returns a
// canceller.
function idle(fn: (deadline?: IdleDeadline) => void): () => void {
    if (typeof window.requestIdleCallback === "function") {
        const h = window.requestIdleCallback(fn, { timeout: 1000 });
        return () => window.cancelIdleCallback(h);
    }
    const h = window.setTimeout(() => fn(), 30);
    return () => window.clearTimeout(h);
}

function scrollTo(el: HTMLElement, focus: boolean) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    if (focus) el.focus({ preventScroll: true });
}

// --- the address ---

const pick = <T extends string>(list: { id: T }[], v: string | null, fallback: T): T =>
    list.find((x) => x.id === v)?.id ?? fallback;

function readQuery(): Query {
    const p = new URLSearchParams(window.location.search);
    const page = Number.parseInt(p.get("page") ?? "", 10);
    const opening = p.get("opening")?.trim().slice(0, 120) || null;
    const lesson = p.get("lesson");
    return {
        page: Number.isFinite(page) && page >= 1 ? page : 1,
        result: pick(RESULTS, p.get("result"), "all"),
        color: pick(COLORS, p.get("color"), "any"),
        time: pick(TIMES, p.get("time"), "any"),
        opening,
        lesson: lesson && /^[a-z0-9-]{1,80}$/.test(lesson) ? lesson : null,
    };
}

// The list's search string for `q` ("" for the defaults), as the address and the viewer's
// "Back to your games" carry it.
function queryString(q: Query): string {
    const p = new URLSearchParams();
    if (q.page > 1) p.set("page", String(q.page));
    if (q.result !== "all") p.set("result", q.result);
    if (q.color !== "any") p.set("color", q.color);
    if (q.time !== "any") p.set("time", q.time);
    if (q.opening) p.set("opening", q.opening);
    if (q.lesson) p.set("lesson", q.lesson);
    return p.toString();
}

function writeQuery(q: Query) {
    const search = queryString(q);
    const url = `${window.location.pathname}${search ? `?${search}` : ""}`;
    if (url !== `${window.location.pathname}${window.location.search}`) {
        window.history.replaceState(null, "", url);
    }
}

// Adds the holes newer than `through` as trouble spots, unless the learner unlinked (or switched)
// while the games loaded. `through` moves on to the newest game even when nothing is added, so
// those games aren't counted again.
function addHoles(
    username: string,
    games: GameRecord[],
    verdicts: GameVerdict[],
    book: BookLine[],
): Marked {
    const before = readProgress();
    const link = before.chesscom;
    if (link?.username?.toLowerCase() !== username.toLowerCase()) return { added: 0, again: 0 };
    const through = link.through;
    const newest = games.reduce((m, g) => (g.endTime > m ? g.endTime : m), "");
    if (through !== null && newest <= through) return { added: 0, again: 0 };
    addGameHoles(newHoleSpots(verdicts, book, through), newest);
    return changes(before, readProgress());
}

function changes(before: ProgressState, after: ProgressState): Marked {
    const misses = new Map(troubleSpots(before).map((s) => [`${s.key}:${s.ply}`, s.mark.misses]));
    let added = 0;
    let again = 0;
    for (const s of troubleSpots(after)) {
        const was = misses.get(`${s.key}:${s.ply}`);
        if (was === undefined) added++;
        else if (s.mark.misses > was) again++;
    }
    return { added, again };
}

// One quiet line for the load: it stays mounted as the live region, so screen readers hear each
// change, and the lists below aren't read out all at once.
function StatusLine({ status, hasData }: { status: Status; hasData: boolean }) {
    let text: React.ReactNode;
    switch (status.kind) {
        case "loading":
            text = loadedText(status.games, status.oldest) ?? "Reading your games…";
            break;
        case "error": {
            const loaded = hasData ? loadedText(status.games, status.oldest) : null;
            text = loaded ? `${loaded}. ${status.message}` : status.message;
            break;
        }
        case "empty":
            text = "No standard games found on Chess.com for this account.";
            break;
        case "done": {
            const marked = markedText(status.marked);
            text = (
                <>
                    {status.games === 1
                        ? "Your only game is loaded."
                        : `All ${thousands(status.games)} games loaded.`}
                    {marked && (
                        <>
                            {" "}
                            <Link
                                href="/review"
                                className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline sm:min-h-0"
                            >
                                {marked}
                            </Link>
                        </>
                    )}
                </>
            );
        }
    }
    return (
        <p
            aria-live="polite"
            className={cn(
                "mt-6 text-sm tabular-nums",
                status.kind === "error" && !hasData ? "text-destructive" : "text-muted-foreground",
            )}
        >
            {text}
        </p>
    );
}

// "Loaded 1,240 games back to March 2022", or null before there are any.
function loadedText(games: number, oldest: string | null): string | null {
    if (games === 0 || !oldest) return null;
    const what = games === 1 ? "1 game" : `${thousands(games)} games`;
    return `Loaded ${what} back to ${monthName(oldest)}`;
}

const thousands = (n: number) => n.toLocaleString("en-GB");

// "2022-03" -> "March 2022".
function monthName(month: string): string {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, 1)).toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    });
}

// "Added 2 trouble spots to Review." / "Marked 1 trouble spot in Review again."
function markedText({ added, again }: Marked): string | null {
    if (added > 0 && again > 0) {
        return `Added ${count(added, "trouble spot")} to Review and marked ${again} again.`;
    }
    if (added > 0) return `Added ${count(added, "trouble spot")} to Review.`;
    if (again > 0) return `Marked ${count(again, "trouble spot")} in Review again.`;
    return null;
}

// --- What to work on ---

function WorkOn({ data, onSee }: { data: Data; onSee: (slug: string) => void }) {
    const { summary } = data;
    return (
        <section className="mt-8">
            <h2 className="font-display text-3xl">What to work on</h2>
            {summary.openings.length > 0 ? (
                <ul className="card-group mt-4 max-w-2xl divide-y divide-border border-y border-border">
                    {summary.openings.map((o) => (
                        <OpeningRow key={o.slug} insight={o} onSee={() => onSee(o.slug)} />
                    ))}
                </ul>
            ) : (
                <p className="mt-2 max-w-xl leading-relaxed text-muted-foreground">
                    None of these games reached an opening you can learn here, on the side you
                    played.
                </p>
            )}
            {summary.outside > 0 && summary.openings.length > 0 && (
                <p className="mt-4 max-w-xl text-sm text-muted-foreground">
                    {summary.outside === 1
                        ? "1 game was in an opening Chesshouse doesn't teach yet."
                        : `${summary.outside} games were in openings Chesshouse doesn't teach yet.`}
                </p>
            )}
        </section>
    );
}

function OpeningRow({ insight: o, onSee }: { insight: OpeningInsight; onSee: () => void }) {
    // Does the results sentence cover every game in this opening? Then "of them" in the hole
    // sentence means the same games.
    const all = o.games <= RECENT;
    const hole = o.holes[0];
    const exits = o.opponentExits.slice(0, 2);
    return (
        <li className="py-5 max-sm:px-4">
            <h3 className="font-display text-2xl leading-tight">
                <Link
                    href={`/openings/${o.slug}`}
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:underline focus-visible:underline sm:min-h-0"
                >
                    {o.opening}
                </Link>
            </h3>
            <p className="mt-2 max-w-[60ch] font-serif text-xl leading-[1.6]">
                {results(o)}
                {hole && (
                    <>
                        {" "}
                        <HoleSentence hole={hole} games={o.games} all={all} />
                    </>
                )}
            </p>
            {exits.map((x) => (
                <ExitLine key={`${x.lineKey}:${x.ply}:${x.playedSan}`} exit={x} />
            ))}
            <div className="mt-3 flex flex-wrap gap-2">
                {hole && (
                    <Button asChild size="sm" variant="secondary" className="max-sm:h-11">
                        <Link
                            href={`/openings/${hole.lineKey}/drill?from=${hole.ply}`}
                            aria-label={`Practise move ${moveNo(hole.ply)} of the ${o.opening}`}
                        >
                            Practise move {moveNo(hole.ply)}
                        </Link>
                    </Button>
                )}
                <Button size="sm" variant="ghost" onClick={onSee} className="max-sm:h-11">
                    {o.games === 1 ? "See this game" : `See these ${o.games} games`}
                </Button>
            </div>
        </li>
    );
}

// "You've lost 8 of your last 10 games in the Caro-Kann Defense."
function results(o: OpeningInsight): string {
    const where = `in the ${o.opening}`;
    if (o.games > RECENT) {
        const { games, losses } = o.recent;
        return losses > 0
            ? `You've lost ${losses} of your last ${games} games ${where}.`
            : `You haven't lost any of your last ${games} games ${where}.`;
    }
    if (o.games === 1) {
        const what = o.wins ? "won" : o.draws ? "drew" : "lost";
        return `You ${what} your only game ${where}.`;
    }
    if (o.losses > 0) return `You've lost ${o.losses} of your ${o.games} games ${where}.`;
    if (o.draws === 0) return `You've won all ${o.games} of your games ${where}.`;
    if (o.wins === 0) return `You've drawn all ${o.games} of your games ${where}.`;
    return `You've won ${o.wins} and drawn ${o.draws} of your ${o.games} games ${where}.`;
}

// "In 6 of them you left the line at move 9: you played 9...h6, where the line plays 9...♘d7."
// `all`: the sentence before covered every game in the opening, not only the recent ones.
function HoleSentence({ hole, games, all }: { hole: Hole; games: number; all: boolean }) {
    const lead = !all
        ? `In ${hole.count} of your ${games} games in it`
        : games === 1
          ? "In it"
          : hole.count === 1
            ? "In one of them"
            : `In ${hole.count} of them`;
    return (
        <>
            {lead} you left the line at move {moveNo(hole.ply)}: you played{" "}
            <Numbered ply={hole.ply} san={hole.playedSan} />, where the line plays{" "}
            <Numbered ply={hole.ply} san={hole.expectedSan} className="text-primary" />.
        </>
    );
}

// "Your opponents left the line with 3.exd5 in 5 games." (A move one of our sidelines covers
// keeps the game in book, so an exit never has a sideline to point to.)
function ExitLine({ exit }: { exit: OpponentExit }) {
    return (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Your opponents left the line with <Numbered ply={exit.ply} san={exit.playedSan} /> in{" "}
            {count(exit.count, "game")}.
        </p>
    );
}

// --- All games ---

function AllGames({
    total,
    filtered,
    shown,
    page,
    pages,
    query,
    lessonName,
    families,
    naming,
    verdicts,
    openings,
    headingRef,
    listSearch,
    onFilter,
    onPage,
}: {
    total: number;
    filtered: number;
    shown: GameRecord[];
    page: number;
    pages: number;
    query: Query;
    lessonName: string | null;
    families: [string, number][]; // most common first
    naming: boolean; // some games aren't named yet
    verdicts: Map<string, GameVerdict>;
    openings: Map<string, string>;
    headingRef: React.RefObject<HTMLHeadingElement | null>;
    listSearch: string;
    onFilter: (change: Partial<Omit<Query, "page">>) => void;
    onPage: (page: number) => void;
}) {
    const now = useNow();
    // The chosen family stays a choice while the games that carry it are still being named.
    const choices =
        query.opening && !families.some(([f]) => f === query.opening)
            ? [...families, [query.opening, null] as const]
            : families;

    return (
        <section className="mt-12">
            <h2
                ref={headingRef}
                tabIndex={-1}
                className="scroll-mt-24 font-display text-3xl outline-none"
            >
                All games
            </h2>
            <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                {filtered === total
                    ? `${total === 1 ? "1 standard game" : `${thousands(total)} standard games`}, newest first.`
                    : `${thousands(filtered)} of ${thousands(total)} games, newest first.`}
            </p>
            <div role="group" aria-label="Filter the games" className="mt-4 grid gap-2">
                <Segmented
                    label="Result"
                    options={RESULTS}
                    value={query.result}
                    onChange={(result) => onFilter({ result })}
                />
                <div className="flex flex-wrap items-center gap-2">
                    <Segmented
                        label="Colour"
                        options={COLORS}
                        value={query.color}
                        onChange={(color) => onFilter({ color })}
                    />
                    <Segmented
                        label="Time control"
                        options={TIMES}
                        value={query.time}
                        onChange={(time) => onFilter({ time })}
                    />
                    <label htmlFor="opening-filter" className="sr-only">
                        Opening
                    </label>
                    <select
                        id="opening-filter"
                        value={query.opening ?? ""}
                        onChange={(e) => onFilter({ opening: e.target.value || null })}
                        className="press min-h-11 max-w-full rounded-lg bg-muted px-3 text-sm text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10"
                    >
                        <option value="">Any opening</option>
                        {choices.map(([family, n]) => (
                            <option key={family} value={family}>
                                {n === null ? family : `${family} (${thousands(n)})`}
                            </option>
                        ))}
                    </select>
                    {lessonName && (
                        <button
                            type="button"
                            onClick={() => onFilter({ lesson: null })}
                            aria-label={`Show every opening, not only the ${lessonName}`}
                            className="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
                        >
                            {lessonName}
                            <X className="size-3.5 text-muted-foreground" aria-hidden />
                        </button>
                    )}
                </div>
            </div>
            {shown.length === 0 ? (
                <p className="mt-6 max-w-xl leading-relaxed text-muted-foreground">
                    {query.opening && naming
                        ? `Looking for your games in the ${query.opening}…`
                        : emptyText(query, lessonName)}
                </p>
            ) : (
                <>
                    <ul className="card-group mt-4 max-w-2xl divide-y divide-border border-y border-border">
                        {shown.map((g) => {
                            const v = verdicts.get(g.id);
                            const ours = v?.slug ? (openings.get(v.slug) ?? null) : null;
                            return (
                                <GameRow
                                    key={g.id}
                                    game={g}
                                    v={v}
                                    opening={gameNames.get(g.id) ?? ours}
                                    listSearch={listSearch}
                                    now={now}
                                />
                            );
                        })}
                    </ul>
                    {pages > 1 && (
                        <nav
                            aria-label="Pages"
                            className="mt-3 flex max-w-2xl items-center justify-between gap-2"
                        >
                            <Button
                                variant="ghost"
                                onClick={() => onPage(page - 1)}
                                disabled={page <= 1}
                                className="max-sm:h-11"
                            >
                                Newer
                            </Button>
                            <p className="text-sm text-muted-foreground tabular-nums">
                                Page {thousands(page)} of {thousands(pages)}
                            </p>
                            <Button
                                variant="ghost"
                                onClick={() => onPage(page + 1)}
                                disabled={page >= pages}
                                className="max-sm:h-11"
                            >
                                Older
                            </Button>
                        </nav>
                    )}
                </>
            )}
        </section>
    );
}

// A row of toggle buttons for one filter (aria-pressed), on the muted surface.
function Segmented<T extends string>({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: { id: T; label: string }[];
    value: T;
    onChange: (v: T) => void;
}) {
    return (
        <div
            role="group"
            aria-label={label}
            className="inline-flex flex-wrap rounded-lg bg-muted p-1"
        >
            {options.map((o) => (
                <button
                    key={o.id}
                    type="button"
                    aria-pressed={value === o.id}
                    onClick={() => onChange(o.id)}
                    className={cn(
                        "press min-h-11 rounded-md px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8",
                        value === o.id
                            ? "bg-secondary text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                    )}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

const RESULT_WORDS: Record<Result, string> = {
    all: "No games",
    wins: "No wins",
    losses: "No losses",
    draws: "No draws",
    left: "No games where you left the line",
};
const TIME_WORDS: Record<TimeFilter, string> = {
    any: "",
    bullet: "in bullet",
    blitz: "in blitz",
    rapid: "in rapid",
    daily: "in daily chess",
};

// "No losses with Black in blitz yet."
function emptyText(q: Query, lessonName: string | null): string {
    const parts = [RESULT_WORDS[q.result]];
    if (q.color !== "any") parts.push(`with ${q.color === "white" ? "White" : "Black"}`);
    if (q.time !== "any") parts.push(TIME_WORDS[q.time]);
    if (q.opening) parts.push(`in the ${q.opening}`);
    if (lessonName && lessonName !== q.opening) parts.push(`in the ${lessonName}`);
    return `${parts.join(" ")} yet.`;
}

function GameRow({
    game: g,
    v,
    opening,
    listSearch,
    now,
}: {
    game: GameRecord;
    v: GameVerdict | undefined;
    opening: string | null; // the Lichess name, or else our opening's
    listSearch: string;
    now: Date | null;
}) {
    const leftPly = v?.leftPly;
    const name = opening ?? "Opening Chesshouse doesn't teach";
    return (
        <li>
            <Link
                href={gameHref(g.id, listSearch)}
                className="flex min-h-11 items-start gap-4 py-3 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none max-sm:px-4 sm:-mx-3 sm:rounded-md sm:px-3"
            >
                <div className="min-w-0 flex-1">
                    <p>
                        <span
                            className={cn(
                                "font-medium",
                                g.result === "win" && "text-success",
                                g.result === "loss" && "text-destructive",
                            )}
                        >
                            {resultWords(g)}
                        </span>{" "}
                        <span className="text-muted-foreground">
                            against {withRating(g.opponent.name, g.opponent.rating)}
                        </span>
                    </p>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground" title={name}>
                        {name}
                    </p>
                    {leftPly !== undefined && (
                        <p
                            className={cn(
                                "mt-0.5 text-sm",
                                v?.leftBy === "you" ? "text-foreground" : "text-faint-foreground",
                            )}
                        >
                            {v?.leftBy === "you"
                                ? `Left the line at move ${moveNo(leftPly)}`
                                : `Your opponent left the book at move ${moveNo(leftPly)}`}
                        </p>
                    )}
                </div>
                <div className="shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                    <p>{timeClassWord(g.timeClass)}</p>
                    {now && <p className="mt-0.5">{whenPlayed(g.endTime, now)}</p>}
                </div>
            </Link>
        </li>
    );
}
