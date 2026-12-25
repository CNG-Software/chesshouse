"use client";

// One of the learner's Chess.com games on the board (/games/game?id=<game id>). The page is
// static, so the address is read in the browser. The game comes from the cache (lib/chesscom.ts
// findGame), or from a background load that stops once it turns up. Its moves are replayed into
// positions by lib/game-replay.ts (chess.ts underneath), and compared with our lines
// (lib/game-insights.ts verdict, with the book from /data/book): the viewer opens on the position
// before the move that left the line, and links to practising it.
//
// The parts: game-header.tsx (the way back, "Newer game" and "Older game", the heading, the
// Lichess opening name), the board with our line's move as the green G arrow and the best move
// from the Lichess cloud (use-evals.ts) as the Y arrow when it differs, eval-bar.tsx,
// eval-graph.tsx (the evaluation over the game, and the scrubber), position-note.tsx (the move on
// the board and its verdict, lib/move-verdict.ts through judgements.ts), game-moves.tsx and
// best-moves.tsx. "Previous mistake" and "Next mistake" go to the position before one of the
// learner's inaccuracies, mistakes or blunders, and hide the answer there until it's asked for or
// the learner steps on. Nothing plays on its own, and nothing is evaluated by an engine of ours.
import { memo, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import type { Arrow } from "@chesshouse/openings";
import { START_FEN, uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { MoveLine } from "@/components/figurine";
import { BestMoves } from "@/components/games/best-moves";
import { EvalBar } from "@/components/games/eval-bar";
import { EvalGraph, ExitKey, GraphKey } from "@/components/games/eval-graph";
import { GameHeader, OpeningName, OpenLink, TopBar } from "@/components/games/game-header";
import { GameMoves } from "@/components/games/game-moves";
import { gameHref, listHref, loadBook } from "@/components/games/game-text";
import {
    cleanNote,
    coverage,
    judge,
    playedBy,
    slipOf,
    type Slip,
} from "@/components/games/judgements";
import { PositionNote } from "@/components/games/position-note";
import { SOFT_OFF, SoftButton } from "@/components/games/soft-button";
import { useEvals } from "@/components/games/use-evals";
import { useNeighbours } from "@/components/games/use-neighbours";
import { findGame, isChessComError, loadAllGames, toInput, type GameRecord } from "@/lib/chesscom";
import { verdict, type BookLine, type GameVerdict } from "@/lib/game-insights";
import { replay, type ReplayPly } from "@/lib/game-replay";
import { loadNames, type NameMap } from "@/lib/opening-names";
import { useOpeningLines } from "@/lib/opening-lines";
import { useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export function GameViewer() {
    // useSearchParams needs a boundary: the static page holds the fallback.
    return (
        <Suspense fallback={<TopBar back="/games" />}>
            <FromAddress />
        </Suspense>
    );
}

// The chosen game, and its neighbours in the list. The top row stays put (and keeps the keyboard's
// place) from game to game; everything under it starts again with the game's own key.
function FromAddress() {
    const params = useSearchParams();
    const router = useRouter();
    const progress = useProgress();
    const now = useNow(); // null until mounted, when the saved progress is known too
    const id = params.get("id");
    // The list's page and filters, carried in `list` for "Back to your games".
    const list = params.get("list");
    const back = listHref(list);
    const username = progress.chesscom?.username ?? null;
    // The last game opened (or not found): its neighbours are looked up from then on.
    const [settled, setSettled] = useState<{ id: string; found: boolean } | null>(null);
    const steps = useNeighbours({
        username: now ? username : null,
        id,
        list: list ?? "",
        settled,
        // Replaced, not pushed: the browser's Back still returns to the list.
        onGo: (to) => router.replace(gameHref(to, list ?? undefined), { scroll: false }),
    });

    if (!now) return <TopBar back={back} />;
    if (!username) {
        return (
            <>
                <TopBar back={back} />
                <Note>
                    Link your Chess.com username on{" "}
                    <Link href="/games" className="text-primary underline-offset-4 hover:underline">
                        Your games
                    </Link>{" "}
                    to see your games here.
                </Note>
            </>
        );
    }
    if (!id) {
        return (
            <>
                <TopBar back={back} />
                <Note>No game was chosen.</Note>
            </>
        );
    }
    return (
        <>
            <TopBar back={back} steps={steps} />
            <GameLoader
                key={`${username.toLowerCase()}:${id}`}
                username={username}
                id={id}
                onSettled={setSettled}
            />
        </>
    );
}

type Loaded =
    | { kind: "loading" }
    | { kind: "missing" }
    | { kind: "error"; message: string }
    | { kind: "ready"; game: GameRecord; book: BookLine[] | null };

// `onSettled` says how it went, so the neighbours can be looked up without racing this. Memoised:
// that look-up draws the top row again with every month it reads.
const GameLoader = memo(function GameLoader({
    username,
    id,
    onSettled,
}: {
    username: string;
    id: string;
    onSettled: (s: { id: string; found: boolean }) => void;
}) {
    const [state, setState] = useState<Loaded>({ kind: "loading" });

    useEffect(() => {
        const ctrl = new AbortController();
        const { signal } = ctrl;
        (async () => {
            // The book only adds the line's story; without it the game still replays.
            const book = loadBook().catch(() => null);
            let game = await findGame(username, id);
            if (signal.aborted) return;
            if (!game) {
                // Not cached: read the history until it turns up, then stop.
                const search = new AbortController();
                const stop = () => search.abort();
                signal.addEventListener("abort", stop);
                let found = null as GameRecord | null;
                const res = await loadAllGames(username, {
                    signal: search.signal,
                    onProgress: (p) => {
                        found ??= p.games.find((g) => g.id === id) ?? null;
                        if (found) search.abort();
                    },
                });
                signal.removeEventListener("abort", stop);
                if (signal.aborted) return;
                game =
                    found ?? (Array.isArray(res) ? (res.find((g) => g.id === id) ?? null) : null);
                if (!game && isChessComError(res) && res.error !== "aborted") {
                    setState({ kind: "error", message: res.message });
                    onSettled({ id, found: false });
                    return;
                }
            }
            if (!game) {
                setState({ kind: "missing" });
                onSettled({ id, found: false });
                return;
            }
            const lines = await book;
            if (signal.aborted) return;
            setState({ kind: "ready", game, book: lines });
            onSettled({ id, found: true });
        })().catch(() => {
            if (!signal.aborted) {
                setState({ kind: "error", message: "Something went wrong opening this game." });
            }
        });
        return () => ctrl.abort();
    }, [username, id, onSettled]);

    if (state.kind === "loading") {
        return (
            // Tall, so the page doesn't jump up between two games.
            <p className="mt-6 min-h-svh text-muted-foreground" aria-live="polite">
                Opening the game…
            </p>
        );
    }
    if (state.kind === "missing") {
        return <Note>This game isn&apos;t among your Chess.com games any more.</Note>;
    }
    if (state.kind === "error") return <Note>{state.message}</Note>;
    return <Viewer game={state.game} book={state.book} />;
});

// The opening's positions evaluated when the viewer opens: the start and the first SWEEP_PLIES.
const SWEEP_PLIES = 30;

// The board is as wide as the screen's height allows, so that it, the graph and the step and
// mistake buttons fit on one screen. From lg, 24rem is everything else in that stack (the site's
// header, the headings, the graph and the buttons); below it, 24.5rem plus the phone's tab bar.
// Never under 22rem (16rem below lg: a small phone scrolls instead). If the heights in this stack
// change, so do these. The evaluation bar stands to the board's right: in the gap between the
// columns from lg, in the board's own column (pr-13) on tablets.
const LAYOUT =
    "mt-4 grid gap-6 sm:mt-5 sm:gap-8 lg:grid-cols-[min(34rem,max(22rem,calc(100svh_-_24rem)))_minmax(0,1fr)] lg:gap-20";
const BOARD_COLUMN =
    "mx-auto w-full min-w-0 [--board:min(34rem,max(16rem,calc(100svh_-_var(--bottom-nav,0px)_-_env(safe-area-inset-top)_-_24.5rem)))] sm:max-lg:max-w-(--board) sm:max-lg:pr-13";
// On phones only the board narrows: the graph and the buttons keep the whole width.
const BOARD = "relative max-sm:mx-auto max-sm:max-w-(--board)";

// Two short lines, so both fit in one row with the step buttons (68px each, 44px high on phones);
// one line once the row is 29rem wide.
const MISTAKE_BUTTON =
    "h-11 w-17 px-1.5 text-xs leading-4 whitespace-normal sm:h-10 @[29rem]:w-auto @[29rem]:px-4 @[29rem]:text-sm";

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
    // The position a mistake button asked about, and whether its answer has been shown; null once
    // the learner moves on.
    const [asked, setAsked] = useState<{ at: number; shown: boolean } | null>(null);
    const go = useCallback(
        (p: number) => {
            const to = Math.max(0, Math.min(total, p));
            if (to === pos) return; // still here: a question being asked stays open
            setAsked(null);
            setPos(to);
        },
        [pos, total],
    );
    const ask = (p: number) => {
        setPos(p);
        setAsked({ at: p, shown: false });
    };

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

    // The catalog's names: undefined while loading, null if it couldn't be loaded.
    const [names, setNames] = useState<NameMap | null | undefined>(undefined);
    useEffect(() => {
        let live = true;
        loadNames()
            .then((n) => live && setNames(n))
            .catch(() => live && setNames(null));
        return () => {
            live = false;
        };
    }, []);

    // fens[p]: the position after p plies.
    const fens = useMemo(() => [START_FEN, ...(plies ?? []).map((p) => p.fen)], [plies]);
    const sweep = useMemo(() => fens.slice(0, SWEEP_PLIES + 1), [fens]);
    // The position on the board, then the one before it (to judge the move just played).
    const want = pos > 0 ? [fens[pos]!, fens[pos - 1]!] : [fens[0]!];
    const evals = useEvals(plies ? sweep : [], plies ? want : []);
    // The matched opening's lessons, for the explanation of our move.
    const lessons = useOpeningLines(v?.slug ? [v.slug] : null);

    const lesson = line && v?.slug ? { name: lineLabel(line), slug: v.slug } : null;

    if (!plies) {
        return (
            <>
                <GameHeader game={game} lesson={lesson} />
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
    const fen = fens[pos]!;
    const judgements = plies.map((_, i) => judge(i, plies, fens, evals, names, inBook));

    // The learner's inaccuracies, mistakes and blunders: `ply` is the position to find it from.
    const slips = judgements.flatMap((j, ply) => {
        const kind = slipOf(j);
        return kind && playedBy(ply, game.color) ? [{ ply, kind }] : [];
    });
    const earlier = slips.findLast((s) => s.ply < pos);
    // "Next mistake" starts with this very position until it has been asked about (the viewer
    // may open on one).
    const later = slips.find((s) => s.ply > pos || (s.ply === pos && asked?.at !== pos));
    const asking: Slip | null =
        asked?.at === pos && !asked.shown ? (slips.find((s) => s.ply === pos)?.kind ?? null) : null;

    const over = endedText(game);
    const known = coverage({ fens, evals, swept: SWEEP_PLIES + 1, over: over !== null });
    const clean =
        known.settled && names !== undefined
            ? cleanNote({ judgements, side: game.color, plies, fens, evals })
            : null;

    // Our line's move from here, while the game is still on it.
    const onLine = line !== undefined && pos <= inBook && pos < line.ucis.length;
    const oursUci = onLine ? line.ucis[pos] : undefined;
    const oursSan = onLine ? line.sans[pos] : undefined;
    const myTurn = playedBy(pos, game.color);
    const here = evals.get(fen);
    const best = here?.lines[0] ?? null;
    const bestUci = best?.ucis[0];
    const arrows: Arrow[] = [];
    // The G arrow is drawn only on the learner's turn; the Y arrow is dropped only when it
    // would sit on top of it. Neither gives the answer away while the learner is thinking.
    const shownOurs = myTurn ? oursUci : undefined;
    if (!asking) {
        if (shownOurs) arrows.push({ ...uciSquares(shownOurs), color: "G" });
        if (bestUci && bestUci !== shownOurs) arrows.push({ ...uciSquares(bestUci), color: "Y" });
    }
    // Our move's explanation from the lesson: undefined while it loads, null when there's none.
    const ourLesson = lessons.lines?.find((l) => l.key === line?.key)?.line;
    const explanation =
        !onLine || !myTurn || lessons.failed
            ? null
            : lessons.lines === null
              ? undefined
              : (ourLesson?.steps.find((st) => st.ply === pos + 1)?.comment ?? null);

    return (
        <>
            <GameHeader game={game} lesson={lesson} />
            <OpeningName names={names} plies={plies} pos={pos} />
            <div className={LAYOUT}>
                <div className={BOARD_COLUMN}>
                    <div className={BOARD}>
                        <BoardFrame>
                            <LazyBoard
                                fen={fen}
                                orientation={game.color}
                                interactive={false}
                                lastMove={last ? uciSquares(last.uci) : null}
                                arrows={arrows}
                            />
                        </BoardFrame>
                        <EvalBar
                            best={best}
                            orientation={game.color}
                            layout="vertical"
                            className="absolute inset-y-0 left-full ml-5 hidden sm:flex"
                        />
                    </div>
                    <EvalBar
                        best={best}
                        orientation={game.color}
                        layout="horizontal"
                        className="mt-4 h-4 sm:hidden"
                    />
                    <div className="mt-2.5 sm:mt-5">
                        <EvalGraph
                            best={fens.map((f) => evals.get(f)?.lines[0] ?? null)}
                            pos={pos}
                            exit={exit}
                            slips={slips.map((s) => ({ at: s.ply + 1, kind: s.kind }))}
                            onSeek={go}
                        />
                    </div>
                    {/* Always one line: what the look-ups are waiting for, then how far they got. */}
                    <p
                        aria-live="polite"
                        className="mt-1 min-h-4 text-xs leading-4 text-muted-foreground"
                    >
                        {known.note}
                    </p>
                    <div
                        className="@container mt-1.5 flex flex-wrap items-center justify-between gap-1 sm:mt-2"
                        role="toolbar"
                        aria-label="Step through the game"
                    >
                        <SoftButton
                            variant="outline"
                            className={MISTAKE_BUTTON}
                            onClick={() => earlier && ask(earlier.ply)}
                            off={!earlier}
                        >
                            Previous mistake
                        </SoftButton>
                        <div className="flex items-center justify-center gap-0.5 sm:gap-1.5">
                            <SoftButton
                                variant="ghost"
                                size="icon"
                                className="size-11 sm:size-9"
                                onClick={() => go(0)}
                                off={pos === 0}
                                aria-label="Start"
                            >
                                <ChevronFirst />
                            </SoftButton>
                            <SoftButton
                                variant="secondary"
                                size="icon-lg"
                                className="size-11 sm:size-10"
                                onClick={() => go(pos - 1)}
                                off={pos === 0}
                                aria-label="Previous move"
                            >
                                <ChevronLeft />
                            </SoftButton>
                            <SoftButton
                                size="icon-lg"
                                className="size-11 sm:size-10"
                                onClick={() => go(pos + 1)}
                                off={pos === total}
                                aria-label="Next move"
                            >
                                <ChevronRight />
                            </SoftButton>
                            <SoftButton
                                variant="ghost"
                                size="icon"
                                className="size-11 sm:size-9"
                                onClick={() => go(total)}
                                off={pos === total}
                                aria-label="End"
                            >
                                <ChevronLast />
                            </SoftButton>
                        </div>
                        <SoftButton
                            variant="outline"
                            className={MISTAKE_BUTTON}
                            onClick={() => later && ask(later.ply)}
                            off={!later}
                        >
                            Next mistake
                        </SoftButton>
                    </div>
                    {/* With no mistakes to mark, how far that goes takes the place of their key. */}
                    <div className="mt-2.5 min-h-8 text-center text-xs leading-4 text-muted-foreground">
                        <span aria-live="polite">{clean}</span>
                        {!clean ? (
                            <GraphKey exit={exit !== null} />
                        ) : (
                            exit !== null && (
                                <span className="ml-3">
                                    <ExitKey />
                                </span>
                            )
                        )}
                    </div>
                    <p className="mt-1 hidden text-center text-xs text-muted-foreground sm:block">
                        Arrow keys step through the game. Home and End jump to its start and end.
                    </p>
                </div>

                {/* From lg the moves come before the best moves: everything above and including
                    them has a fixed height, and only the end of the column grows. */}
                <div className="flex min-w-0 flex-col gap-4">
                    <PositionNote
                        pos={pos}
                        plies={plies}
                        side={game.color}
                        v={v}
                        exit={exit}
                        just={last ? (judgements[pos - 1] ?? null) : null}
                        asking={asking}
                    />
                    <BestMoves
                        fen={fen}
                        ply={pos}
                        matched={line !== undefined}
                        ours={oursSan ? { san: oursSan, mine: myTurn, explanation } : null}
                        evaluation={here}
                        status={evals.status(fen)}
                        ended={pos === total ? over : null}
                        hidden={asking !== null}
                        onShow={() => setAsked({ at: pos, shown: true })}
                        className="lg:order-1"
                    />
                    <section className="rounded-lg border border-border p-3">
                        <GameMoves
                            plies={plies}
                            pos={pos}
                            side={game.color}
                            inBook={inBook}
                            exit={exit}
                            leftBy={v?.leftBy ?? null}
                            judgements={judgements}
                            onJump={go}
                        />
                        {inBook > 0 && (
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 px-2 text-xs text-muted-foreground">
                                <p>Your moves in colour followed the line.</p>
                                {exit !== null && (
                                    <button
                                        type="button"
                                        onClick={() => go(exit)}
                                        aria-disabled={pos === exit || undefined}
                                        className={cn(
                                            "text-foreground underline-offset-4 hover:underline max-sm:min-h-11",
                                            SOFT_OFF,
                                        )}
                                    >
                                        Go to where the game left the line
                                    </button>
                                )}
                            </div>
                        )}
                    </section>
                </div>
            </div>
            <OpenLink url={game.url} />
        </>
    );
}

// What the panel says at the end of a game that ended on the board: nothing to evaluate there.
function endedText(g: GameRecord): string | null {
    if (g.how === "checkmate") return "Checkmate. The game is over.";
    if (g.how === "stalemate") return "Stalemate. The game is drawn.";
    return null;
}

// "Caro-Kann Defense, Classical Variation", or the opening alone when the book has no name.
function lineLabel(line: BookLine): string {
    return line.name ? `${line.opening}, ${line.name}` : line.opening;
}

function Note({ children }: { children: React.ReactNode }) {
    return <p className="mt-6 max-w-xl leading-relaxed text-muted-foreground">{children}</p>;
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
