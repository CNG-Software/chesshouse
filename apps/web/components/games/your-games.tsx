"use client";

// "Your games": the learner links a Chess.com username, and the page reads their whole public
// history (lib/chesscom.ts) and shows every game, 20 to a page with filters, each opening in the
// game viewer (game-viewer.tsx), beside their record (games-record.tsx) and what to work on, from
// the newest RECENT_GAMES games compared with our lines as SAN text (work-on.tsx,
// lib/game-insights.ts). From lg the games are on the left and the rest is a sticky column on the
// right; below lg the record and one sentence come first. Holes seen in at least two games become
// trouble spots (progress.ts addGameHoles), once each: `through` remembers the newest game
// already counted.
//
// Cached first: the cached games paint at once, then the background load reads the months that
// are new or unfinished, newest first, one request at a time; leaving the page stops it and the
// next visit resumes from the cache. Each game also gets its Lichess opening name (the deepest
// named catalog position in its first NAME_PLIES plies, lib/opening-names.ts), lazily: the page
// on screen first, then the rest in idle time, memoised by game id. The page and the filters
// live in the address (?page=3&result=losses&color=black&time=blitz&opening=…&lesson=…), read
// after mount and written with history.replaceState, so Back from a game lands where it left.
// The filtered games are also left in game-order.ts, for the viewer's Newer and Older.
// The lines come from the static /data/book route and the names from /data/catalog, so no lesson
// or catalog data ships in this bundle. Progress is empty on the server and the first render,
// so everything that depends on the link renders after mount.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setGameOrder } from "@/components/games/game-order";
import { GameRow, idle } from "@/components/games/game-row";
import { count, loadBook, thousands } from "@/components/games/game-text";
import {
    RecordPanel,
    type OpeningsState,
    type RecordFilter,
} from "@/components/games/games-record";
import { WorkOn } from "@/components/games/work-on";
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
    record,
    summarise,
    verdict,
    type BookLine,
    type GameVerdict,
    type GamesRecord,
} from "@/lib/game-insights";
import { replay } from "@/lib/game-replay";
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

// The load's state, shown in the quiet line under the heading.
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
    lesson: string | null; // one of our openings, by slug ("See all your games")
};

const RESULTS: { id: Result; label: string }[] = [
    { id: "all", label: "All" },
    { id: "wins", label: "Wins" },
    { id: "losses", label: "Losses" },
    { id: "draws", label: "Draws" },
    { id: "left", label: "Left the line" },
];
const COLORS: { id: ColorFilter; label: string }[] = [
    { id: "any", label: "Any colour" },
    { id: "white", label: "White" },
    { id: "black", label: "Black" },
];
const TIMES: { id: TimeFilter; label: string }[] = [
    { id: "any", label: "Any time control" },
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

// While the games are being named, the page is drawn again at most this often.
const NAMED_EVERY = 250;

// The Lichess name of each game and the ply it was reached at, by id (null: no named position).
// Kept for the session, so the list is named at once when the learner comes back from a game.
const gameNames = new Map<string, { name: string; ply: number } | null>();

// The best and worst openings as last settled, for the session: shown while a refresh, or a new
// visit, reads the games again. `partial`: they came from the saved games, as the load failed.
let lastBest:
    (Pick<GamesRecord, "best" | "worst"> & { username: string; partial: boolean }) | null = null;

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
        <section className="mt-4 max-w-xl animate-fade-in">
            <p className="font-serif text-xl leading-relaxed text-foreground/85">
                Link your Chess.com username to see every game you&apos;ve played there, with the
                name of its opening and the best moves.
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
    const [named, setNamed] = useState(0);
    const listHeading = useRef<HTMLHeadingElement>(null);
    const unlinkButton = useRef<HTMLButtonElement>(null);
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

    const fetchNames = useCallback(() => {
        setNames(undefined);
        loadNames()
            .then(setNames)
            .catch(() => setNames(null));
    }, []);
    useEffect(() => fetchNames(), [fetchNames]);

    // The address follows the page and the filters.
    useEffect(() => {
        writeQuery(query);
    }, [query]);

    const verdicts = useMemo(() => {
        const map = new Map<string, GameVerdict>();
        if (book) for (const g of games) map.set(g.id, verdictOf(verdictCache.current, g, book));
        return map;
    }, [games, book]);

    const summary = useMemo(() => {
        if (!book || games.length === 0) return null;
        const recent = games.slice(0, RECENT_GAMES).map((g) => verdicts.get(g.id)!);
        return summarise(recent, book);
    }, [games, book, verdicts]);

    const openings = useMemo(() => new Map((book ?? []).map((l) => [l.slug, l.opening])), [book]);

    // The games the filters let through, and the page of them on screen. Only the Opening filter
    // depends on the names, which are kept outside React: `named` stands for them.
    const namedFor = query.opening ? named : 0;
    const filtered = useMemo(
        () => games.filter((g) => matches(g, query, verdicts.get(g.id))),
        [games, query, verdicts, namedFor],
    );
    const loading = status.kind === "loading";
    const done = status.kind === "done";
    const naming = names !== null && games.some((g) => !gameNames.has(g.id));
    // The filtered list is final: every month is read, and an opening filter has every name.
    const complete = done && !(query.opening && (naming || names === null));
    // While it can still grow, a page past its end is kept, not cut back: it may yet fill.
    const growing = loading || (query.opening !== null && naming);
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
    const page = growing ? query.page : Math.min(query.page, pages);
    const onPage = filtered.slice((page - 1) * PAGE, page * PAGE);
    const pageIds = onPage.map((g) => g.id).join("\n");
    // Each game's link carries the list's address, for "Back to your games".
    const listSearch = queryString({ ...query, page });

    // Once the list is final, a page past its end is written back as the last page.
    useEffect(() => {
        if (complete && query.page !== page) setQuery((q) => ({ ...q, page }));
    }, [complete, page, query.page]);

    // The viewer's Newer and Older follow the list as it's filtered now.
    useEffect(() => {
        if (summary) {
            setGameOrder(
                username,
                filtered.map((g) => g.id),
                complete,
            );
        }
    }, [username, summary, filtered, complete]);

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
        let drawn = performance.now();
        const step = (deadline?: IdleDeadline) => {
            const until = performance.now() + Math.max(8, deadline?.timeRemaining() ?? 12);
            let n = 0;
            while (i < todo.length && (n < 4 || performance.now() < until)) {
                const g = todo[i++]!;
                if (!gameNames.has(g.id)) gameNames.set(g.id, nameGame(names, g));
                n++;
            }
            if (i >= todo.length || performance.now() - drawn >= NAMED_EVERY) {
                drawn = performance.now();
                setNamed((x) => x + 1);
            }
            if (i < todo.length) cancel = idle(step);
        };
        if (i < todo.length) cancel = idle(step);
        return () => cancel();
    }, [names, games, pageIds]);

    // The Opening filter's choices: the families named so far, most common first.
    const families = useMemo(() => {
        const n = new Map<string, number>();
        for (const g of games) {
            const f = familyOfGame(g);
            if (f) n.set(f, (n.get(f) ?? 0) + 1);
        }
        return [...n.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));
    }, [games, named]);

    // The totals follow the load; the best and worst openings wait for every game and its name,
    // so they don't flicker (without a family, record() leaves them out). Until then the last
    // settled ones stay. When the load fails, they come from the games it left us with.
    const failed = status.kind === "error";
    const settled = (done || failed) && Boolean(names) && !naming;
    const results = useMemo(
        () =>
            record(
                games.map((g) => ({
                    color: g.color,
                    result: g.result,
                    family: settled ? familyOfGame(g) : null,
                })),
            ),
        [games, settled],
    );
    useEffect(() => {
        if (settled && games.length > 0) {
            const { best, worst } = results;
            lastBest = { username, best, worst, partial: failed };
        }
    }, [settled, games, results, username, failed]);
    const last = !settled && lastBest?.username === username ? lastBest : null;
    const openingsState: OpeningsState =
        settled || last ? "ready" : names === null ? "none" : loading ? "loading" : "naming";

    // Why no game is shown, if none is.
    const lessonName = query.lesson ? (openings.get(query.lesson) ?? null) : null;
    const none = noGames(query, lessonName);
    let emptyText = `${none} yet.`;
    if (query.opening && names === null) {
        emptyText =
            "Couldn't load the opening names, so your games can't be filtered by opening. Refresh to try again.";
    } else if (query.opening && naming)
        emptyText = `Looking for your games in the ${query.opening}…`;
    else if (filtered.length > 0) emptyText = "Still loading older games…";
    else if (loading) emptyText = `${none} so far. Still loading older games…`;
    else if (failed) emptyText = `${none} among the games saved on this device.`;

    // A filter change starts again from the first page.
    const filter = (change: Partial<Omit<Query, "page">>) =>
        setQuery((q) => ({ ...q, ...change, page: 1 }));

    // Scrolls to the top of the list when it's off the screen (or, with `below`, low on it).
    function reveal(below: boolean) {
        requestAnimationFrame(() => {
            const h = listHeading.current;
            if (!h) return;
            const { top } = h.getBoundingClientRect();
            if (top < 0 || (below && top > window.innerHeight * 0.6)) scrollTo(h, false);
        });
    }

    function goPage(p: number) {
        setQuery((q) => ({ ...q, page: Math.min(Math.max(1, p), pages) }));
        reveal(false);
    }

    // The button goes away with the last filter, so the focus moves to the list's heading.
    function clearFilters(change: Partial<Query> = DEFAULT_QUERY) {
        setQuery((q) => ({ ...q, ...change, page: 1 }));
        listHeading.current?.focus({ preventScroll: true });
    }

    // A line of the record: exactly the games it counts, or every game when it's pressed again.
    const recordOn = (f: RecordFilter) => sameFilters(query, { ...DEFAULT_QUERY, ...f });
    function pickRecord(f: RecordFilter) {
        setQuery(recordOn(f) ? DEFAULT_QUERY : { ...DEFAULT_QUERY, ...f });
        reveal(true);
    }

    // "See all your games" (What to work on): every game in one opening, scrolled into view.
    function seeOpening(slug: string) {
        setQuery({ ...DEFAULT_QUERY, lesson: slug });
        requestAnimationFrame(() => {
            const h = listHeading.current;
            if (h) scrollTo(h, true);
        });
    }

    return (
        <section className="animate-fade-in">
            <div className="mt-1 flex items-center gap-3 sm:mt-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 text-sm">
                    <p className="[overflow-wrap:anywhere]">{username}</p>
                    <StatusLine status={status} hasData={games.length > 0} />
                </div>
                <div className="-mr-3 flex shrink-0 max-sm:-my-0.5">
                    <Button
                        variant="ghost"
                        size="sm"
                        // Not disabled, which would drop the keyboard focus.
                        aria-disabled={loading}
                        onClick={() => {
                            if (loading) return;
                            void refresh();
                            if (names === null) fetchNames();
                        }}
                        className={cn(ARIA_DISABLED, "text-muted-foreground max-sm:h-11")}
                    >
                        Refresh
                    </Button>
                    <Button
                        ref={unlinkButton}
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirming(true)}
                        disabled={confirming}
                        className="text-muted-foreground max-sm:h-11"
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
                            onClick={() => {
                                setConfirming(false);
                                requestAnimationFrame(() => unlinkButton.current?.focus());
                            }}
                            className="max-sm:h-11"
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            )}
            {summary && (
                <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-y-3.5 sm:mt-6 sm:gap-y-6 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-x-8 xl:gap-x-10">
                    {/* The side column scrolls inside when it's taller than the screen; its padding
                        keeps the lines' hover and focus from being cut off. */}
                    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-y-4.5 sm:gap-y-6 lg:sticky lg:top-[calc(5.5rem+env(safe-area-inset-top))] lg:col-start-2 lg:row-start-1 lg:-mx-3 lg:max-h-[calc(100svh-7rem-env(safe-area-inset-top))] lg:gap-y-8 lg:self-start lg:overflow-y-auto lg:px-3 lg:pb-2 lg:[scrollbar-width:thin]">
                        <RecordPanel
                            record={
                                last ? { ...results, best: last.best, worst: last.worst } : results
                            }
                            openings={openingsState}
                            partial={failed || Boolean(last?.partial)}
                            isOn={recordOn}
                            onPick={pickRecord}
                        />
                        <WorkOn summary={summary} onSee={seeOpening} />
                    </div>
                    <AllGames
                        total={games.length}
                        filtered={filtered.length}
                        shown={onPage}
                        listSearch={listSearch}
                        page={page}
                        pages={pages}
                        query={query}
                        lessonName={lessonName}
                        families={families}
                        named={names !== null}
                        emptyText={emptyText}
                        verdicts={verdicts}
                        openings={openings}
                        headingRef={listHeading}
                        onFilter={filter}
                        onClear={clearFilters}
                        onPage={goPage}
                    />
                </div>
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
function nameGame(names: NameMap, g: GameRecord): { name: string; ply: number } | null {
    try {
        const plies = replay(g.sans.slice(0, NAME_PLIES));
        return plies ? openingOf(names, plies) : null;
    } catch {
        return null;
    }
}

// The game's Lichess family ("Sicilian Defense"), or null when it has none or isn't named yet.
function familyOfGame(g: GameRecord): string | null {
    const named = gameNames.get(g.id);
    return named ? familyOf(named.name) : null;
}

function matches(g: GameRecord, q: Query, v: GameVerdict | undefined): boolean {
    if (q.lesson && v?.slug !== q.lesson) return false;
    if (q.color !== "any" && g.color !== q.color) return false;
    if (q.time !== "any" && g.timeClass !== q.time) return false;
    if (q.opening && familyOfGame(g) !== q.opening) return false;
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

// A button that can't be used now but keeps the keyboard focus: aria-disabled and a click that does
// nothing, looking like a disabled one.
const ARIA_DISABLED = "aria-disabled:pointer-events-none aria-disabled:opacity-50";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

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

// The same games, whatever the page.
const sameFilters = (a: Query, b: Query) =>
    queryString({ ...a, page: 1 }) === queryString({ ...b, page: 1 });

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
                "tabular-nums",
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
    named,
    emptyText,
    verdicts,
    openings,
    headingRef,
    listSearch,
    onFilter,
    onClear,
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
    named: boolean; // names are loaded or on their way (false: they couldn't be loaded)
    emptyText: string; // what to say when no game is shown
    verdicts: Map<string, GameVerdict>;
    openings: Map<string, string>;
    headingRef: React.RefObject<HTMLHeadingElement | null>;
    listSearch: string;
    onFilter: (change: Partial<Omit<Query, "page">>) => void;
    onClear: (change?: Partial<Query>) => void;
    onPage: (page: number) => void;
}) {
    const now = useNow();
    const narrowed = !sameFilters(query, DEFAULT_QUERY);
    // The chosen family stays a choice while the games that carry it are still being named.
    const choices = [
        { id: "", label: "Any opening" },
        ...(query.opening && !families.some(([f]) => f === query.opening)
            ? [{ id: query.opening, label: query.opening }]
            : []),
        ...families.map(([f, n]) => ({ id: f, label: `${f} (${thousands(n)})` })),
    ];

    return (
        <section className="min-w-0 lg:col-start-1 lg:row-start-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <h2
                    ref={headingRef}
                    tabIndex={-1}
                    className="scroll-mt-24 font-display text-2xl outline-none"
                >
                    All games
                </h2>
                <p className="text-sm text-muted-foreground tabular-nums">
                    {filtered === total ? (
                        <>
                            {thousands(total)} <span className="max-sm:hidden">standard </span>
                            {total === 1 ? "game" : "games"}, newest first.
                        </>
                    ) : (
                        `${thousands(filtered)} of ${thousands(total)} games, newest first.`
                    )}
                </p>
            </div>
            {/* One row where the four controls fit side by side (min-w), else two. */}
            <div
                role="group"
                aria-label="Filter the games"
                className="mt-1.5 flex flex-wrap gap-1.5 sm:mt-2 sm:gap-2 lg:mt-3"
            >
                <Segmented
                    label="Result"
                    options={RESULTS}
                    value={query.result}
                    onChange={(result) => onFilter({ result })}
                />
                <div className="grid min-w-full flex-1 grid-cols-[10fr_13.7fr_11.3fr] gap-1.5 sm:min-w-96 sm:gap-2 lg:max-xl:min-w-84 lg:max-xl:gap-1.5 xl:grid-cols-[7.125rem_9.375rem_minmax(0,1fr)]">
                    <Select
                        id="color-filter"
                        label="Colour"
                        options={COLORS}
                        value={query.color}
                        any="any"
                        onChange={(color) => onFilter({ color })}
                    />
                    <Select
                        id="time-filter"
                        label="Time control"
                        options={TIMES}
                        value={query.time}
                        any="any"
                        onChange={(time) => onFilter({ time })}
                    />
                    <Select
                        id="opening-filter"
                        label="Opening"
                        options={choices}
                        value={query.opening ?? ""}
                        any=""
                        onChange={(opening) => onFilter({ opening: opening || null })}
                    />
                </div>
            </div>
            {narrowed && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    {lessonName && (
                        <button
                            type="button"
                            onClick={() => onClear({ lesson: null })}
                            aria-label={`Show every opening, not only the ${lessonName}`}
                            className="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
                        >
                            {lessonName}
                            <X className="size-3.5 text-muted-foreground" aria-hidden />
                        </button>
                    )}
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onClear()}
                        className="text-muted-foreground first:-ml-3 max-sm:h-11"
                    >
                        Clear filters
                    </Button>
                </div>
            )}
            {shown.length === 0 ? (
                <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">{emptyText}</p>
            ) : (
                <>
                    <ul className="card-group mt-2 divide-y sm:mt-3 divide-border border-y border-border">
                        {shown.map((g) => {
                            const v = verdicts.get(g.id);
                            const ours = v?.slug ? openings.get(v.slug) : undefined;
                            // undefined until the game is named (null: it has no name).
                            const name =
                                gameNames.get(g.id) ??
                                (gameNames.has(g.id) || !named ? null : undefined);
                            return (
                                <GameRow
                                    key={g.id}
                                    game={g}
                                    v={v}
                                    opening={
                                        name?.name ?? ours ?? (name === null ? null : undefined)
                                    }
                                    namedPly={name === null ? null : name?.ply}
                                    listSearch={listSearch}
                                    now={now}
                                />
                            );
                        })}
                    </ul>
                    {pages > 1 && (
                        <nav
                            aria-label="Pages"
                            className="mt-3 flex items-center justify-between gap-2"
                        >
                            <Button
                                variant="ghost"
                                aria-disabled={page <= 1}
                                onClick={() => page > 1 && onPage(page - 1)}
                                className={cn(ARIA_DISABLED, "max-sm:h-11")}
                            >
                                Newer
                            </Button>
                            <p className="text-sm text-muted-foreground tabular-nums">
                                Page {thousands(page)} of {thousands(pages)}
                            </p>
                            <Button
                                variant="ghost"
                                aria-disabled={page >= pages}
                                onClick={() => page < pages && onPage(page + 1)}
                                className={cn(ARIA_DISABLED, "max-sm:h-11")}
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

// A row of toggle buttons for one filter (aria-pressed), on the muted surface. On phones it fills
// the row, and scrolls sideways on the narrowest ones.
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
            className="flex max-w-full overflow-x-auto rounded-lg bg-muted max-sm:w-full sm:p-1"
        >
            {options.map((o) => (
                <button
                    key={o.id}
                    type="button"
                    aria-pressed={value === o.id}
                    onClick={() => onChange(o.id)}
                    className={cn(
                        "press min-h-11 shrink-0 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-sm:grow max-sm:rounded-lg sm:min-h-8 lg:max-xl:px-2 lg:max-xl:text-[13px]",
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

// A native menu for one filter. `any` is the choice that filters nothing: anything else is set in
// the full text colour, like a pressed button.
function Select<T extends string>({
    id,
    label,
    options,
    value,
    any,
    onChange,
}: {
    id: string;
    label: string;
    options: { id: T; label: string }[];
    value: T;
    any: T;
    onChange: (v: T) => void;
}) {
    return (
        <div className="relative min-w-0">
            <label htmlFor={id} className="sr-only">
                {label}
            </label>
            <select
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value as T)}
                className={cn(
                    "h-11 w-full appearance-none truncate rounded-lg pr-5 pl-2 text-[13px] transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10 sm:pr-7 sm:pl-2.5 sm:text-sm lg:max-xl:pr-5 lg:max-xl:pl-2 lg:max-xl:text-[13px]",
                    value === any
                        ? "bg-muted text-muted-foreground hover:text-foreground"
                        : "bg-secondary text-foreground",
                )}
            >
                {options.map((o) => (
                    // The menu itself is drawn by the system, on some of them in these colours.
                    <option key={o.id} value={o.id} className="bg-popover text-popover-foreground">
                        {o.label}
                    </option>
                ))}
            </select>
            <ChevronDown
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 text-muted-foreground sm:right-2 lg:max-xl:right-1.5"
            />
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

// "No losses with Black in blitz"
function noGames(q: Query, lessonName: string | null): string {
    const parts = [RESULT_WORDS[q.result]];
    if (q.color !== "any") parts.push(`with ${q.color === "white" ? "White" : "Black"}`);
    if (q.time !== "any") parts.push(TIME_WORDS[q.time]);
    if (q.opening) parts.push(`in the ${q.opening}`);
    if (lessonName && lessonName !== q.opening) parts.push(`in the ${lessonName}`);
    return parts.join(" ");
}
