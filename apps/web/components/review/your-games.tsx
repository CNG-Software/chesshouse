"use client";

// "Your games": the learner links a Chess.com username, and the page reads their recent public
// games (lib/chesscom.ts), compares them with our lines as SAN text (lib/game-insights.ts) and
// shows two things: what to work on, opening by opening, and the recent games themselves, each
// opening in the game viewer (game-viewer.tsx). Holes seen in at least two games become trouble
// spots (progress.ts addGameHoles), once each: `through` remembers the newest game already
// counted.
//
// Cached first: the games of the last load paint at once, then a quiet refresh runs. The lines
// come from the static /data/book route, so no lesson data ships in this bundle. Progress is
// empty on the server and the first render, so everything that depends on the link renders
// after mount.
import { useCallback, useEffect, useRef, useState } from "react";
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
    loadGames,
    toInput,
    type GameRecord,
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

// What the page shows for a set of games.
type Data = {
    games: GameRecord[]; // newest first
    verdicts: Map<string, GameVerdict>; // by game id
    summary: Summary;
    openings: Map<string, string>; // slug -> the opening's name
};

// The refresh's state, shown in one quiet status line above whatever is on the page.
type Status =
    | { kind: "loading" }
    | { kind: "updated"; at: number; marked: Marked }
    | { kind: "error"; message: string }
    | { kind: "empty" };

// What adding the holes changed in Review: spots that are new, and spots already there that got
// another miss. Counted from the trouble spots themselves, since progress.ts decides which holes
// land (only on lines the learner has studied).
type Marked = { added: number; again: number };

type Filter = "all" | "losses" | "left";
const FILTERS: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "losses", label: "Losses" },
    { id: "left", label: "Left the line" },
];
const PAGE = 20;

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

function analyseGames(games: GameRecord[], book: BookLine[]): Data {
    const list = games.map((g) => verdict(toInput(g), book));
    return {
        games,
        verdicts: new Map(list.map((v) => [v.id, v])),
        summary: summarise(list, book),
        openings: new Map(book.map((l) => [l.slug, l.opening])),
    };
}

function Linked({ username }: { username: string }) {
    const [data, setData] = useState<Data | null>(null);
    const [status, setStatus] = useState<Status>({ kind: "loading" });
    const [confirming, setConfirming] = useState(false);
    const [filter, setFilter] = useState<Filter>("all");
    const [opening, setOpening] = useState<string | null>(null);
    const [shown, setShown] = useState(PAGE);
    const listHeading = useRef<HTMLHeadingElement>(null);
    // The run in flight. A new run (Refresh) aborts it, and so does unmounting: navigating away,
    // unlinking, or StrictMode's second mount.
    const run = useRef<AbortController | null>(null);

    const refresh = useCallback(async () => {
        run.current?.abort();
        const ctrl = (run.current = new AbortController());
        const { signal } = ctrl;
        setStatus({ kind: "loading" });
        try {
            let book: BookLine[];
            try {
                book = await loadBook();
            } catch {
                if (!signal.aborted) {
                    setStatus({
                        kind: "error",
                        message: "Couldn't load the lessons. Check your connection and try again.",
                    });
                }
                return;
            }
            if (signal.aborted) return;
            // Paint the last load's games straight away, while Chess.com is asked for new ones.
            const cached = cachedGames(username);
            if (cached.length > 0) setData((d) => d ?? analyseGames(cached, book));

            const games = await loadGames(username, { signal });
            if (signal.aborted) return;
            if (isChessComError(games)) {
                setStatus({ kind: "error", message: games.message });
                return;
            }
            if (games.length === 0) {
                setData(null);
                setStatus({ kind: "empty" });
                return;
            }
            const next = analyseGames(games, book);
            setData(next);
            const marked = addHoles(username, games, [...next.verdicts.values()], book);
            setStatus({ kind: "updated", at: Date.now(), marked });
        } catch {
            if (!signal.aborted) {
                setStatus({
                    kind: "error",
                    message: "Something went wrong reading your games. Try again.",
                });
            }
        }
    }, [username]);

    useEffect(() => {
        void refresh();
        return () => run.current?.abort();
    }, [refresh]);

    // "See these 4 games": the list below, filtered to one opening, scrolled into view.
    function seeOpening(slug: string) {
        setOpening(slug);
        setFilter("all");
        setShown(PAGE);
        requestAnimationFrame(() => {
            const h = listHeading.current;
            if (!h) return;
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            h.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
            h.focus({ preventScroll: true });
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
            <StatusLine status={status} hasData={data !== null} />
            {data && (
                <>
                    <WorkOn data={data} onSee={seeOpening} />
                    <RecentGames
                        data={data}
                        filter={filter}
                        opening={opening}
                        shown={shown}
                        headingRef={listHeading}
                        onFilter={(f) => {
                            setFilter(f);
                            setShown(PAGE);
                        }}
                        onClearOpening={() => {
                            setOpening(null);
                            setShown(PAGE);
                        }}
                        onMore={() => setShown((n) => n + PAGE)}
                    />
                </>
            )}
        </section>
    );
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

// One quiet line for the refresh: it stays mounted as the live region, so screen readers hear
// each change, and the lists below aren't read out all at once.
function StatusLine({ status, hasData }: { status: Status; hasData: boolean }) {
    const now = useNow();
    let text: React.ReactNode;
    switch (status.kind) {
        case "loading":
            text = hasData ? "Checking for new games…" : "Reading your games…";
            break;
        case "error":
            text = hasData ? `Couldn't check for new games. ${status.message}` : status.message;
            break;
        case "empty":
            text = "No standard games found in your recent months.";
            break;
        case "updated": {
            const minutes = now ? Math.floor((now.getTime() - status.at) / 60_000) : 0;
            const marked = markedText(status.marked);
            text = (
                <>
                    {minutes < 1 ? "Updated just now." : `Updated ${count(minutes, "minute")} ago.`}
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
                "mt-6 text-sm",
                status.kind === "error" && !hasData ? "text-destructive" : "text-muted-foreground",
            )}
        >
            {text}
        </p>
    );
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

// --- Recent games ---

function RecentGames({
    data,
    filter,
    opening,
    shown,
    headingRef,
    onFilter,
    onClearOpening,
    onMore,
}: {
    data: Data;
    filter: Filter;
    opening: string | null;
    shown: number;
    headingRef: React.RefObject<HTMLHeadingElement | null>;
    onFilter: (f: Filter) => void;
    onClearOpening: () => void;
    onMore: () => void;
}) {
    const now = useNow();
    const openingName = opening ? (data.openings.get(opening) ?? null) : null;
    const games = data.games.filter((g) => {
        const v = data.verdicts.get(g.id);
        if (opening && v?.slug !== opening) return false;
        if (filter === "losses") return g.result === "loss";
        if (filter === "left") return v?.leftBy === "you";
        return true;
    });

    return (
        <section className="mt-12">
            <h2
                ref={headingRef}
                tabIndex={-1}
                className="scroll-mt-24 font-display text-3xl outline-none"
            >
                Recent games
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
                Your last {count(data.games.length, "standard game")}, newest first.
            </p>
            <div
                role="group"
                aria-label="Filter the games"
                className="mt-4 flex flex-wrap items-center gap-2"
            >
                <div className="inline-flex rounded-lg bg-muted p-1">
                    {FILTERS.map((f) => (
                        <button
                            key={f.id}
                            type="button"
                            aria-pressed={filter === f.id}
                            onClick={() => onFilter(f.id)}
                            className={cn(
                                "press min-h-11 rounded-md px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8",
                                filter === f.id
                                    ? "bg-secondary text-foreground"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {f.label}
                        </button>
                    ))}
                </div>
                {openingName && (
                    <button
                        type="button"
                        onClick={onClearOpening}
                        aria-label={`Show every opening, not only the ${openingName}`}
                        className="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
                    >
                        {openingName}
                        <X className="size-3.5 text-muted-foreground" aria-hidden />
                    </button>
                )}
            </div>
            {games.length === 0 ? (
                <p className="mt-6 max-w-xl leading-relaxed text-muted-foreground">
                    {emptyText(filter, openingName)}
                </p>
            ) : (
                <>
                    <ul className="card-group mt-4 max-w-2xl divide-y divide-border border-y border-border">
                        {games.slice(0, shown).map((g) => (
                            <GameRow
                                key={g.id}
                                game={g}
                                v={data.verdicts.get(g.id)}
                                opening={openingOf(data, g.id)}
                                now={now}
                            />
                        ))}
                    </ul>
                    {games.length > shown && (
                        <Button variant="ghost" onClick={onMore} className="mt-3 max-sm:h-11">
                            Show more
                        </Button>
                    )}
                </>
            )}
        </section>
    );
}

function openingOf(data: Data, id: string): string | null {
    const slug = data.verdicts.get(id)?.slug;
    return slug ? (data.openings.get(slug) ?? null) : null;
}

function emptyText(filter: Filter, opening: string | null): string {
    if (filter === "losses") {
        return opening
            ? `No losses in the ${opening} in your recent games.`
            : "No losses in your recent games.";
    }
    if (filter === "left") {
        return opening
            ? `You didn't leave the line in the ${opening} in your recent games.`
            : "You didn't leave the line in your recent games.";
    }
    return opening ? `No games in the ${opening} yet.` : "No games yet.";
}

function GameRow({
    game: g,
    v,
    opening,
    now,
}: {
    game: GameRecord;
    v: GameVerdict | undefined;
    opening: string | null;
    now: Date | null;
}) {
    const leftPly = v?.leftPly;
    return (
        <li>
            <Link
                href={gameHref(g.id)}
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
                    <p className="mt-0.5 text-sm text-muted-foreground">
                        {opening ?? "Opening Chesshouse doesn't teach"}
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
