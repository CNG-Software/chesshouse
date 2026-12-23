"use client";

// "Your games": the learner links a Chess.com username, and the page reads their recent public
// games (lib/chesscom.ts), compares them with our lines as SAN text (lib/game-insights.ts) and
// says, opening by opening, where they leave the line. Holes seen in at least two games become
// trouble spots (progress.ts addGameHoles), once each: `through` remembers the newest game
// already counted. The lines come from the static /data/book route, so no lesson data ships in
// this bundle. Progress is empty on the server and the first render, so everything that depends
// on the link renders after mount.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Move } from "@/components/figurine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkUser, isChessComError, loadGames } from "@/lib/chesscom";
import {
    newHoleSpots,
    RECENT,
    summarise,
    verdict,
    type BookLine,
    type GameInput,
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

let bookLoad: Promise<BookLine[]> | null = null;

function loadBook(): Promise<BookLine[]> {
    if (!bookLoad) {
        bookLoad = fetch("/data/book").then((r) => {
            if (!r.ok) throw new Error(`book: ${r.status}`);
            return r.json() as Promise<BookLine[]>;
        });
        bookLoad.catch(() => (bookLoad = null)); // a failed load can be retried
    }
    return bookLoad;
}

type Analysis =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "empty" }
    | { status: "done"; summary: Summary; marked: Marked };

// What adding the holes changed in Review: spots that are new, and spots already there that got
// another miss. Counted from the trouble spots themselves, since progress.ts decides which holes
// land (only on lines the learner has studied).
type Marked = { added: number; again: number };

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
    const [analysis, setAnalysis] = useState<Analysis>({ status: "loading" });
    const [confirming, setConfirming] = useState(false);
    // The run in flight. A new run (Refresh) aborts it, and so does unmounting: navigating away,
    // unlinking, or StrictMode's second mount.
    const run = useRef<AbortController | null>(null);

    const analyse = useCallback(async () => {
        run.current?.abort();
        const ctrl = (run.current = new AbortController());
        const { signal } = ctrl;
        setAnalysis({ status: "loading" });
        try {
            let book: BookLine[];
            try {
                book = await loadBook();
            } catch {
                if (!signal.aborted) {
                    setAnalysis({
                        status: "error",
                        message: "Couldn't load the lessons. Check your connection and try again.",
                    });
                }
                return;
            }
            const games = await loadGames(username, { signal });
            if (signal.aborted) return;
            if (isChessComError(games)) {
                setAnalysis({ status: "error", message: games.message });
                return;
            }
            if (games.length === 0) {
                setAnalysis({ status: "empty" });
                return;
            }
            const verdicts = games.map((g) => verdict(g, book));
            const summary = summarise(verdicts, book);
            const marked = addHoles(username, games, verdicts, book);
            setAnalysis({ status: "done", summary, marked });
        } catch {
            if (!signal.aborted) {
                setAnalysis({
                    status: "error",
                    message: "Something went wrong reading your games. Try again.",
                });
            }
        }
    }, [username]);

    useEffect(() => {
        void analyse();
        return () => run.current?.abort();
    }, [analyse]);

    return (
        <section className="animate-fade-in">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="mr-auto text-muted-foreground">
                    Your Chess.com games, as <span className="text-foreground">{username}</span>
                </p>
                <div className="flex gap-2">
                    <Button
                        variant="secondary"
                        onClick={() => void analyse()}
                        disabled={analysis.status === "loading"}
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
            <AnalysisView analysis={analysis} />
        </section>
    );
}

// Adds the holes newer than `through` as trouble spots, unless the learner unlinked (or switched)
// while the games loaded. `through` moves on to the newest game even when nothing is added, so
// those games aren't counted again.
function addHoles(
    username: string,
    games: GameInput[],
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

// The status line is the live region (it stays mounted, so screen readers hear each change);
// the openings below it aren't read out all at once.
function AnalysisView({ analysis }: { analysis: Analysis }) {
    return (
        <>
            <p
                aria-live="polite"
                className={
                    analysis.status === "error"
                        ? "mt-8 text-destructive"
                        : "mt-8 text-muted-foreground"
                }
            >
                <Status analysis={analysis} />
            </p>
            {analysis.status === "done" && <Insights {...analysis} />}
        </>
    );
}

function Status({ analysis }: { analysis: Analysis }) {
    switch (analysis.status) {
        case "loading":
            return "Reading your games…";
        case "error":
            return analysis.message;
        case "empty":
            return "No standard games found in your recent months.";
        case "done":
            return (
                <>
                    From your last {count(analysis.summary.total, "standard game")}.
                    {markedText(analysis.marked) && (
                        <>
                            {" "}
                            <Link
                                href="/review"
                                className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline sm:min-h-0"
                            >
                                {markedText(analysis.marked)}
                            </Link>
                        </>
                    )}
                </>
            );
    }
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

function Insights({ summary }: { summary: Summary }) {
    return (
        <>
            {summary.openings.length > 0 ? (
                <ul className="card-group mt-6 max-w-2xl divide-y divide-border border-y border-border">
                    {summary.openings.map((o) => (
                        <OpeningRow key={o.slug} insight={o} />
                    ))}
                </ul>
            ) : (
                <p className="mt-6 max-w-xl leading-relaxed text-muted-foreground">
                    None of these games reached an opening you can learn here, on the side you
                    played.
                </p>
            )}
            {summary.outside > 0 && summary.openings.length > 0 && (
                <p className="mt-6 max-w-xl text-sm text-muted-foreground">
                    {summary.outside === 1
                        ? "1 game was in an opening Chesshouse doesn't teach yet."
                        : `${summary.outside} games were in openings Chesshouse doesn't teach yet.`}
                </p>
            )}
        </>
    );
}

function OpeningRow({ insight: o }: { insight: OpeningInsight }) {
    // Does the results sentence cover every game in this opening? Then "of them" in the hole
    // sentence means the same games.
    const all = o.games <= RECENT;
    const hole = o.holes[0];
    const exits = o.opponentExits.slice(0, 2);
    return (
        <li className="py-5 max-sm:px-4">
            <h2 className="font-display text-2xl leading-tight">
                <Link
                    href={`/openings/${o.slug}`}
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:underline focus-visible:underline sm:min-h-0"
                >
                    {o.opening}
                </Link>
            </h2>
            <p className="mt-2 max-w-[60ch] font-serif text-xl leading-[1.6]">
                {results(o)}
                {hole && (
                    <>
                        {" "}
                        <HoleSentence hole={hole} games={o.games} all={all} />
                    </>
                )}
            </p>
            {hole && (
                <Button asChild size="sm" variant="secondary" className="mt-3 max-sm:h-11">
                    <Link
                        href={`/openings/${hole.lineKey}/drill?from=${hole.ply}`}
                        aria-label={`Practise move ${moveNo(hole.ply)} of the ${o.opening}`}
                    >
                        Practise move {moveNo(hole.ply)}
                    </Link>
                </Button>
            )}
            {exits.map((x) => (
                <ExitLine key={`${x.lineKey}:${x.ply}:${x.playedSan}`} exit={x} />
            ))}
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

// A 0-based ply's move number: ply 0 is White's first move.
const moveNo = (ply: number) => Math.floor(ply / 2) + 1;

// "9.♘f3" or "9...h6", in figurines like every other move on the site.
function Numbered({ ply, san, className }: { ply: number; san: string; className?: string }) {
    return (
        <span className={className ? `whitespace-nowrap ${className}` : "whitespace-nowrap"}>
            {moveNo(ply)}
            {ply % 2 === 0 ? "." : "..."}
            <Move san={san} />
        </span>
    );
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
