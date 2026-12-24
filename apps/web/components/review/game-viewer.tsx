"use client";

// One of the learner's Chess.com games on the board (/review/games/game?id=<game id>). The page
// is static, so the id is read after mount, like drill-page.tsx's ?from=. The game comes from
// the last load's cache (lib/chesscom.ts findGame), or a fresh load when it isn't there. Its
// moves are replayed into positions by lib/game-replay.ts (chess.ts underneath), and compared
// with our lines (lib/game-insights.ts verdict, with the book from /data/book): the viewer opens
// on the position before the move that left the line, draws the line's move as the green "our
// idea" arrow, and links to practising it. Nothing plays on its own.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import type { Arrow } from "@chesshouse/openings";
import { START_FEN, uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move, MoveLine } from "@/components/figurine";
import {
    loadBook,
    moveNo,
    Numbered,
    resultWords,
    timeClassWord,
    withRating,
} from "@/components/review/game-text";
import { Button } from "@/components/ui/button";
import { findGame, isChessComError, loadGames, toInput, type GameRecord } from "@/lib/chesscom";
import { verdict, type BookLine, type Color, type GameVerdict } from "@/lib/game-insights";
import { replay, type ReplayPly } from "@/lib/game-replay";
import { useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export function GameViewer() {
    const progress = useProgress();
    const now = useNow();
    const username = progress.chesscom?.username ?? null;
    // undefined until read after mount; null when the address has none.
    const [id, setId] = useState<string | null | undefined>(undefined);

    useEffect(() => {
        setId(new URLSearchParams(window.location.search).get("id"));
    }, []);

    if (!now || id === undefined) return <BackLink />;
    if (!username) {
        return (
            <Note>
                Link your Chess.com username on{" "}
                <Link
                    href="/review/games"
                    className="text-primary underline-offset-4 hover:underline"
                >
                    Your games
                </Link>{" "}
                to see your games here.
            </Note>
        );
    }
    if (!id) return <Note>No game was chosen.</Note>;
    return <GameLoader key={`${username.toLowerCase()}:${id}`} username={username} id={id} />;
}

type Loaded =
    | { kind: "loading" }
    | { kind: "missing" }
    | { kind: "error"; message: string }
    | { kind: "ready"; game: GameRecord; book: BookLine[] | null };

function GameLoader({ username, id }: { username: string; id: string }) {
    const [state, setState] = useState<Loaded>({ kind: "loading" });

    useEffect(() => {
        const ctrl = new AbortController();
        const { signal } = ctrl;
        (async () => {
            // The book only adds the line's story; without it the game still replays.
            const book = loadBook().catch(() => null);
            let game = findGame(username, id);
            if (!game) {
                const res = await loadGames(username, { signal });
                if (signal.aborted) return;
                if (isChessComError(res)) {
                    setState({ kind: "error", message: res.message });
                    return;
                }
                game = res.find((g) => g.id === id) ?? null;
            }
            if (!game) {
                setState({ kind: "missing" });
                return;
            }
            const lines = await book;
            if (!signal.aborted) setState({ kind: "ready", game, book: lines });
        })().catch(() => {
            if (!signal.aborted) {
                setState({ kind: "error", message: "Something went wrong opening this game." });
            }
        });
        return () => ctrl.abort();
    }, [username, id]);

    if (state.kind === "loading") {
        return (
            <>
                <BackLink />
                <p className="mt-6 text-muted-foreground" aria-live="polite">
                    Opening the game…
                </p>
            </>
        );
    }
    if (state.kind === "missing") {
        return <Note>This game isn&apos;t among your recent games any more.</Note>;
    }
    if (state.kind === "error") return <Note>{state.message}</Note>;
    return <Viewer game={state.game} book={state.book} />;
}

function Viewer({ game, book }: { game: GameRecord; book: BookLine[] | null }) {
    const plies = useMemo<ReplayPly[] | null>(() => {
        try {
            return replay(game.sans);
        } catch {
            return null;
        }
    }, [game.sans]);
    const v = useMemo<GameVerdict | null>(
        () => (book ? verdict(toInput(game), book) : null),
        [game, book],
    );
    const line = v?.lineKey ? book?.find((l) => l.key === v.lineKey) : undefined;
    const total = plies?.length ?? 0;
    // The exit, when the replay reaches it.
    const exit = v?.leftPly !== undefined && v.leftPly < total ? v.leftPly : null;
    // How many plies from the start follow our line.
    const inBook = exit ?? (line ? Math.min(line.sans.length, total) : 0);

    const [pos, setPos] = useState(() => exit ?? 0);
    const go = useCallback((p: number) => setPos(Math.max(0, Math.min(total, p))), [total]);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
            if (typing(e.target) || inDialog(e.target)) return;
            if (e.key === "ArrowRight") go(pos + 1);
            else if (e.key === "ArrowLeft") go(pos - 1);
            else if (e.key === "Home") go(0);
            else if (e.key === "End") go(total);
            else return;
            e.preventDefault();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [go, pos, total]);

    if (!plies) {
        return (
            <>
                <BackLink />
                <GameHeader game={game} opening={lineLabel(line)} slug={v?.slug ?? null} />
                <p className="mt-6 text-muted-foreground">
                    This game&apos;s moves couldn&apos;t be read.
                </p>
                <p className="mt-4 max-w-[60ch] font-serif text-lg leading-relaxed">
                    <MoveLine sans={game.sans} />
                </p>
                <OpenLink url={game.url} />
            </>
        );
    }

    const last = pos > 0 ? plies[pos - 1]! : null;
    const fen = last ? last.fen : START_FEN;
    const expectedUci = exit !== null && v?.leftBy === "you" ? line?.ucis[exit] : undefined;
    const arrows: Arrow[] =
        pos === exit && expectedUci ? [{ ...uciSquares(expectedUci), color: "G" }] : [];
    const atExit = exit !== null && (pos === exit || pos === exit + 1);

    return (
        <>
            <BackLink />
            <GameHeader game={game} opening={lineLabel(line)} slug={v?.slug ?? null} />
            <div className="mt-6 grid gap-3 sm:gap-8 lg:grid-cols-[minmax(0,34rem)_1fr] lg:gap-14">
                <div className="lesson-board">
                    <BoardFrame>
                        <LazyBoard
                            fen={fen}
                            orientation={game.color}
                            interactive={false}
                            lastMove={last ? uciSquares(last.uci) : null}
                            arrows={arrows}
                        />
                    </BoardFrame>
                    <GameTicks
                        total={total}
                        pos={pos}
                        side={game.color}
                        inBook={inBook}
                        exit={exit}
                        onSeek={go}
                    />
                    <div
                        className="mt-1.5 flex items-center justify-center gap-1.5 sm:mt-4"
                        role="toolbar"
                        aria-label="Step through the game"
                    >
                        <Button
                            variant="ghost"
                            size="icon"
                            className="size-11 sm:size-9"
                            onClick={() => go(0)}
                            disabled={pos === 0}
                            aria-label="Start"
                        >
                            <ChevronFirst />
                        </Button>
                        <Button
                            variant="secondary"
                            size="icon-lg"
                            className="size-11 sm:size-10"
                            onClick={() => go(pos - 1)}
                            disabled={pos === 0}
                            aria-label="Previous move"
                        >
                            <ChevronLeft />
                        </Button>
                        <Button
                            size="icon-lg"
                            className="size-11 sm:size-10"
                            onClick={() => go(pos + 1)}
                            disabled={pos === total}
                            aria-label="Next move"
                        >
                            <ChevronRight />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="size-11 sm:size-9"
                            onClick={() => go(total)}
                            disabled={pos === total}
                            aria-label="End"
                        >
                            <ChevronLast />
                        </Button>
                    </div>
                    <p className="mt-3 hidden text-center text-xs text-muted-foreground sm:block">
                        Arrow keys step through the game. Home and End jump to its start and end.
                    </p>
                </div>

                <div className="flex flex-col gap-6">
                    <section className="min-h-28" aria-live="polite">
                        {atExit && v ? (
                            <ExitCallout v={v} lineKey={line?.key ?? null} />
                        ) : (
                            <Position
                                ply={pos}
                                last={last}
                                side={game.color}
                                exit={exit}
                                onExit={() => exit !== null && go(exit)}
                            />
                        )}
                    </section>

                    <section className="rounded-lg border border-border p-3">
                        <GameMoves
                            plies={plies}
                            pos={pos}
                            side={game.color}
                            inBook={inBook}
                            exit={exit}
                            leftBy={v?.leftBy ?? null}
                            onJump={go}
                        />
                        {inBook > 0 && (
                            <p className="mt-2 px-2 text-xs text-muted-foreground">
                                Your moves in colour followed the line.
                            </p>
                        )}
                    </section>

                    <OpenLink url={game.url} />
                </div>
            </div>
        </>
    );
}

// "Caro-Kann Defense, Classical Variation", or the opening alone when the book has no name.
function lineLabel(line: BookLine | undefined): string | null {
    if (!line) return null;
    return line.name ? `${line.opening}, ${line.name}` : line.opening;
}

// "You (1204) vs opp (1250)", the result, the date and time class, and our opening.
function GameHeader({
    game: g,
    opening,
    slug,
}: {
    game: GameRecord;
    opening: string | null;
    slug: string | null;
}) {
    const date = new Date(g.endTime).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
    });
    return (
        <header className="mt-4">
            <h1 className="font-display text-3xl leading-tight sm:text-5xl">
                {withRating("You", g.me.rating)} vs {withRating(g.opponent.name, g.opponent.rating)}
            </h1>
            <p className="mt-2 text-lg">
                {resultWords(g)}, with {g.color === "white" ? "White" : "Black"}.
            </p>
            <p className="mt-1 text-muted-foreground">
                {g.timeClass === "other" ? date : `${timeClassWord(g.timeClass)}, ${date}`}
                {opening && slug && (
                    <>
                        {". "}
                        <Link
                            href={`/openings/${slug}`}
                            className="inline-flex min-h-11 items-center text-foreground underline-offset-4 hover:underline sm:min-h-0"
                        >
                            {opening}
                        </Link>
                    </>
                )}
            </p>
        </header>
    );
}

// At the move that left the line: what was played, what the line plays, and practising it.
function ExitCallout({ v, lineKey }: { v: GameVerdict; lineKey: string | null }) {
    const ply = v.leftPly!;
    if (v.leftBy === "opponent") {
        return (
            <p className="animate-fade-in max-w-[60ch] font-serif text-xl leading-[1.6] text-muted-foreground">
                Your opponent left the book here with <Numbered ply={ply} san={v.played ?? ""} />.
            </p>
        );
    }
    return (
        <div className="animate-fade-in">
            <p className="max-w-[60ch] font-serif text-xl leading-[1.6]">
                Here you played <Numbered ply={ply} san={v.played ?? ""} />. The line plays{" "}
                <Numbered ply={ply} san={v.expected ?? ""} className="text-primary" />.
            </p>
            {lineKey && (
                <Button asChild className="mt-4 max-sm:h-11">
                    <Link href={`/openings/${lineKey}/drill?from=${ply}`}>
                        Practise move {moveNo(ply)}
                    </Link>
                </Button>
            )}
        </div>
    );
}

// Anywhere else: the move on the board, and a way back to the exit.
function Position({
    ply,
    last,
    side,
    exit,
    onExit,
}: {
    ply: number;
    last: ReplayPly | null;
    side: Color;
    exit: number | null;
    onExit: () => void;
}) {
    const mine = last !== null && ((ply - 1) % 2 === 0) === (side === "white");
    return (
        <div>
            {last ? (
                <p className="font-display text-3xl leading-none sm:text-4xl">
                    <span className="mr-2 text-muted-foreground">
                        {moveNo(ply - 1)}.{(ply - 1) % 2 === 1 ? ".." : ""}
                    </span>
                    <Move san={last.san} className={mine ? "text-primary" : undefined} />
                </p>
            ) : (
                <p className="text-muted-foreground">The starting position.</p>
            )}
            {exit !== null && (
                <Button variant="ghost" onClick={onExit} className="-ml-3 mt-3 max-sm:h-11">
                    Go to where the game left the line
                </Button>
            )}
        </div>
    );
}

// The moves in numbered pairs, every one clickable. The learner's moves that still followed the
// line are in the accent; the move that left it is underlined. Only the list scrolls to keep the
// current move in view (scrollIntoView would drag the page on phones; see move-list.tsx).
function GameMoves({
    plies,
    pos,
    side,
    inBook,
    exit,
    leftBy,
    onJump,
}: {
    plies: ReplayPly[];
    pos: number;
    side: Color;
    inBook: number;
    exit: number | null;
    leftBy: "you" | "opponent" | null;
    onJump: (pos: number) => void;
}) {
    const list = useRef<HTMLOListElement>(null);
    const current = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const ol = list.current;
        const el = current.current;
        if (!ol || !el) return;
        const box = ol.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        if (r.top < box.top) ol.scrollTop += r.top - box.top;
        else if (r.bottom > box.bottom) ol.scrollTop += r.bottom - box.bottom;
    }, [pos]);

    const rows: number[][] = [];
    for (let i = 0; i < plies.length; i += 2) rows.push(i + 1 < plies.length ? [i, i + 1] : [i]);

    return (
        <ol
            ref={list}
            aria-label="Moves"
            className="grid max-h-80 grid-cols-[2.5rem_1fr_1fr] gap-y-0.5 overflow-y-auto text-sm tabular-nums"
        >
            {rows.map((pair, r) => (
                <li key={r} className="contents">
                    <span className="py-1 pr-2 text-right text-muted-foreground">{r + 1}.</span>
                    {pair.map((i) => {
                        const p = plies[i]!;
                        const mine = (i % 2 === 0) === (side === "white");
                        const isCurrent = i + 1 === pos;
                        const isExit = i === exit;
                        return (
                            <button
                                key={i}
                                ref={isCurrent ? current : undefined}
                                type="button"
                                onClick={() => onJump(i + 1)}
                                aria-current={isCurrent ? "step" : undefined}
                                aria-label={
                                    isExit
                                        ? `${p.san}, ${leftBy === "you" ? "you left the line" : "your opponent left the book"}`
                                        : undefined
                                }
                                className={cn(
                                    "min-h-11 rounded px-2 py-1 text-left font-serif text-base transition-colors sm:min-h-0",
                                    i < inBook && mine ? "text-primary" : "text-foreground",
                                    isExit &&
                                        "underline decoration-2 underline-offset-4 " +
                                            (leftBy === "you"
                                                ? "decoration-destructive"
                                                : "decoration-faint-foreground"),
                                    isCurrent
                                        ? "bg-secondary ring-1 ring-primary/60"
                                        : "hover:bg-muted",
                                )}
                            >
                                <Move san={p.san} />
                            </button>
                        );
                    })}
                </li>
            ))}
        </ol>
    );
}

// Progress through the game, one tick per move (PlyTicks' look): the moves in book in the
// learner's accent and faint ink, the rest a quieter ink, upcoming ones a surface step, and the
// exit a taller tick. A long game would make the ticks too thin to read, so past TICKS_MAX
// plies it becomes one filled track (the book part in the accent) with a mark at the exit. Tap
// or drag anywhere on it to jump; the arrow keys step it.
const TICKS_MAX = 80;

function GameTicks({
    total,
    pos,
    side,
    inBook,
    exit,
    onSeek,
}: {
    total: number;
    pos: number;
    side: Color;
    inBook: number;
    exit: number | null;
    onSeek: (pos: number) => void;
}) {
    function seek(e: React.PointerEvent<HTMLDivElement>) {
        const box = e.currentTarget.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
        onSeek(Math.round(frac * total));
    }
    if (total === 0) return null;
    return (
        <div
            role="slider"
            tabIndex={0}
            aria-label="Move"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={pos}
            aria-valuetext={
                pos === 0
                    ? "The starting position"
                    : `Move ${moveNo(pos - 1)}, ${(pos - 1) % 2 === 0 ? "White" : "Black"}`
            }
            onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                seek(e);
            }}
            onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e);
            }}
            className="mt-1 flex h-11 cursor-pointer touch-none items-center gap-px rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:mt-4 sm:h-6"
        >
            {total > TICKS_MAX ? (
                <Track total={total} pos={pos} inBook={inBook} exit={exit} />
            ) : (
                Array.from({ length: total }, (_, i) => {
                    const mine = (i % 2 === 0) === (side === "white");
                    return (
                        <span
                            key={i}
                            className={cn(
                                "flex-1 rounded-[1px] transition-colors duration-300",
                                i === exit ? "h-4" : "h-2",
                                i >= pos
                                    ? "bg-secondary ring-1 ring-inset ring-border"
                                    : i < inBook
                                      ? mine
                                          ? "bg-primary"
                                          : "bg-faint-foreground"
                                      : "bg-muted-foreground",
                            )}
                        />
                    );
                })
            )}
        </div>
    );
}

// The long-game form of GameTicks: one track, filled up to the position.
function Track({
    total,
    pos,
    inBook,
    exit,
}: {
    total: number;
    pos: number;
    inBook: number;
    exit: number | null;
}) {
    const pct = (n: number) => `${(n / total) * 100}%`;
    return (
        <div className="relative h-2 w-full rounded-[2px] bg-secondary ring-1 ring-inset ring-border">
            <span
                className="absolute inset-y-0 left-0 rounded-[2px] bg-muted-foreground"
                style={{ width: pct(pos) }}
            />
            <span
                className="absolute inset-y-0 left-0 rounded-l-[2px] bg-primary"
                style={{ width: pct(Math.min(pos, inBook)) }}
            />
            {exit !== null && (
                <span
                    className="absolute top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-foreground"
                    style={{ left: pct(exit) }}
                />
            )}
        </div>
    );
}

function OpenLink({ url }: { url: string }) {
    // Only ever a link to Chess.com itself, whatever the cache holds.
    if (!/^https:\/\/(www\.)?chess\.com\//.test(url)) return null;
    return (
        <p>
            <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline sm:min-h-0"
            >
                Open on Chess.com
            </a>
        </p>
    );
}

function BackLink() {
    return (
        <Link
            href="/review/games"
            className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:min-h-0"
        >
            Back to your games
        </Link>
    );
}

function Note({ children }: { children: React.ReactNode }) {
    return (
        <>
            <BackLink />
            <p className="mt-6 max-w-xl leading-relaxed text-muted-foreground">{children}</p>
        </>
    );
}

// Keys pressed inside a dialog (the Board and theme dialog's radio groups) aren't moves either.
function inDialog(t: EventTarget | null): boolean {
    const el = t instanceof Element ? t : document.activeElement;
    return !!el?.closest('[role="dialog"], [role="alertdialog"], dialog');
}

// Keys typed into a field aren't moves.
function typing(t: EventTarget | null): boolean {
    if (!(t instanceof HTMLElement)) return false;
    return (
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement ||
        t.isContentEditable
    );
}
