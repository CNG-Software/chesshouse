"use client";

// One of the learner's Chess.com games on the board (/review/games/game?id=<game id>). The page
// is static, so the id is read after mount, like drill-page.tsx's ?from=. The game comes from
// the cache (lib/chesscom.ts findGame), or from a background load that stops once it turns up.
// Its moves are replayed into positions by lib/game-replay.ts (chess.ts underneath), and
// compared with our lines (lib/game-insights.ts verdict, with the book from /data/book): the
// viewer opens on the position before the move that left the line, and links to practising it.
// For the position on the board it also shows the Lichess opening name (lib/opening-names.ts,
// the catalog from /data/catalog), our line's move as the green G arrow, the best moves from the
// Lichess cloud (use-evals.ts, best-moves.tsx; the top one as the Y arrow when it differs from
// ours), an evaluation bar (eval-bar.tsx), and a verdict on each move (lib/move-verdict.ts):
// "?!", "?" and "??" in the move list, the word beside the move just played. Nothing plays on
// its own, and nothing is evaluated by an engine of ours.
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import Link from "next/link";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import type { Arrow } from "@chesshouse/openings";
import { START_FEN, uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move, MoveLine } from "@/components/figurine";
import {
    listHref,
    loadBook,
    moveNo,
    Numbered,
    resultWords,
    timeClassWord,
    withRating,
} from "@/components/review/game-text";
import { Button } from "@/components/ui/button";
import { BestMoves } from "@/components/review/best-moves";
import { EvalBar } from "@/components/review/eval-bar";
import { useEvals, type Evals } from "@/components/review/use-evals";
import { findGame, isChessComError, loadAllGames, toInput, type GameRecord } from "@/lib/chesscom";
import { verdict, type BookLine, type Color, type GameVerdict } from "@/lib/game-insights";
import { line as sanLine, replay, type ReplayPly } from "@/lib/game-replay";
import { evalText, verdict as moveVerdict, type Verdict } from "@/lib/move-verdict";
import { loadNames, nameKey, openingOf, type NameMap } from "@/lib/opening-names";
import { useOpeningLines } from "@/lib/opening-lines";
import { useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export function GameViewer() {
    const progress = useProgress();
    const now = useNow();
    const username = progress.chesscom?.username ?? null;
    // undefined until read after mount; null when the address has none.
    const [id, setId] = useState<string | null | undefined>(undefined);
    // Where "Back to your games" goes: the list's page and filters, carried in `list`.
    const [back, setBack] = useState("/review/games");

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        setId(params.get("id"));
        setBack(listHref(params.get("list")));
    }, []);

    return (
        <BackHref.Provider value={back}>
            <Chosen username={username} id={now ? id : undefined} />
        </BackHref.Provider>
    );
}

// The list's address with its page and filters, for every "Back to your games".
const BackHref = createContext("/review/games");

function Chosen({ username, id }: { username: string | null; id: string | null | undefined }) {
    if (id === undefined) return <BackLink />;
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
                    return;
                }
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
        return <Note>This game isn&apos;t among your Chess.com games any more.</Note>;
    }
    if (state.kind === "error") return <Note>{state.message}</Note>;
    return <Viewer game={state.game} book={state.book} />;
}

// The opening's positions evaluated when the viewer opens: the start and the first SWEEP_PLIES.
const SWEEP_PLIES = 30;

// What a move was worth, and for a mistake or blunder what was better (evaluations from White's
// point of view, like the evaluation bar and the top moves: a Black blunder reads "−0.2 instead
// of +1.1").
type Judgement = {
    verdict: Verdict;
    better?: { san: string; best: string; played: string };
};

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
    const fen = fens[pos]!;
    const judgements = plies.map((_, i) => judge(i, plies, fens, evals, names, inBook));

    // Our line's move from here, while the game is still on it.
    const onLine = line !== undefined && pos <= inBook && pos < line.ucis.length;
    const oursUci = onLine ? line.ucis[pos] : undefined;
    const oursSan = onLine ? line.sans[pos] : undefined;
    const myTurn = (pos % 2 === 0) === (game.color === "white");
    const here = evals.get(fen);
    const bestUci = here?.lines[0]?.ucis[0];
    const arrows: Arrow[] = [];
    // The G arrow is drawn only on the learner's turn; the Y arrow is dropped only when it
    // would sit on top of it.
    const shownOurs = myTurn ? oursUci : undefined;
    if (shownOurs) arrows.push({ ...uciSquares(shownOurs), color: "G" });
    if (bestUci && bestUci !== shownOurs) arrows.push({ ...uciSquares(bestUci), color: "Y" });
    // Our move's explanation from the lesson: undefined while it loads, null when there's none.
    const lesson = lessons.lines?.find((l) => l.key === line?.key)?.line;
    const explanation =
        !onLine || !myTurn || lessons.failed
            ? null
            : lessons.lines === null
              ? undefined
              : (lesson?.steps.find((st) => st.ply === pos + 1)?.comment ?? null);
    const best = here?.lines[0] ?? null;

    const atExit = exit !== null && (pos === exit || pos === exit + 1);
    const just = pos > 0 ? (judgements[pos - 1] ?? null) : null;
    const justMine = pos > 0 && ((pos - 1) % 2 === 0) === (game.color === "white");

    return (
        <>
            <BackLink />
            <GameHeader game={game} opening={lineLabel(line)} slug={v?.slug ?? null} />
            <OpeningName names={names} plies={plies} pos={pos} />
            <div className="mt-4 grid gap-3 sm:gap-8 lg:grid-cols-[minmax(0,34rem)_1fr] lg:gap-14">
                <div className="lesson-board">
                    <div className="flex gap-2 sm:gap-3">
                        <EvalBar
                            best={best}
                            orientation={game.color}
                            layout="vertical"
                            className="hidden sm:flex"
                        />
                        <div className="min-w-0 flex-1">
                            <BoardFrame>
                                <LazyBoard
                                    fen={fen}
                                    orientation={game.color}
                                    interactive={false}
                                    lastMove={last ? uciSquares(last.uci) : null}
                                    arrows={arrows}
                                />
                            </BoardFrame>
                        </div>
                    </div>
                    <EvalBar
                        best={best}
                        orientation={game.color}
                        layout="horizontal"
                        className="mt-2 sm:hidden"
                    />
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
                    <section className="min-h-36" aria-live="polite">
                        {atExit && v ? (
                            <ExitCallout v={v} lineKey={line?.key ?? null}>
                                {pos === exit + 1 && last && (
                                    <JustPlayed
                                        j={just}
                                        ply={pos - 1}
                                        san={last.san}
                                        mine={justMine}
                                    />
                                )}
                            </ExitCallout>
                        ) : (
                            <Position
                                ply={pos}
                                last={last}
                                side={game.color}
                                exit={exit}
                                just={just}
                                onExit={() => exit !== null && go(exit)}
                            />
                        )}
                    </section>

                    <BestMoves
                        fen={fen}
                        ply={pos}
                        ours={oursSan ? { san: oursSan, mine: myTurn, explanation } : null}
                        evaluation={here}
                        status={evals.status(fen)}
                        ended={pos === total ? endedText(game) : null}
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

// What the panel says at the end of a game that ended on the board: nothing to evaluate there.
function endedText(g: GameRecord): string | null {
    if (g.how === "checkmate") return "Checkmate. The game is over.";
    if (g.how === "stalemate") return "Stalemate. The game is drawn.";
    return null;
}

// The judgement on ply i (0-based): book when it's in our line (inBook: plies from the start on
// it) or the position after it is named in the catalog; otherwise from the cloud evaluations of
// the positions before and after it, or null while they aren't known.
function judge(
    i: number,
    plies: ReplayPly[],
    fens: string[],
    evals: Evals,
    names: NameMap | null | undefined,
    inBook: number,
): Judgement | null {
    const p = plies[i]!;
    const mover = i % 2 === 0 ? "white" : "black";
    if (i < inBook || (names && Object.hasOwn(names, nameKey(p.fen)))) return { verdict: "book" };
    const before = evals.get(fens[i]!);
    if (!before) return null;
    const after = evals.get(p.fen) ?? null;
    const w = moveVerdict({ before, after, playedUci: p.uci, mover, book: false });
    if (!w) return null;
    if (w !== "mistake" && w !== "blunder") return { verdict: w };
    const top = before.lines[0];
    const played = before.lines.find((l) => l.ucis[0] === p.uci) ?? after?.lines[0];
    const san = top?.ucis[0] ? safeLine(fens[i]!, [top.ucis[0]])?.[0] : undefined;
    if (!top || !played || !san) return { verdict: w };
    return {
        verdict: w,
        better: { san, best: evalText(top), played: evalText(played) },
    };
}

function safeLine(fen: string, ucis: string[]): string[] | null {
    try {
        return sanLine(fen, ucis);
    } catch {
        return null;
    }
}

const GLYPH: Partial<Record<Verdict, string>> = {
    inaccuracy: "?!",
    mistake: "?",
    blunder: "??",
};
const VERDICT_WORD: Record<Verdict, string> = {
    book: "Book",
    best: "Best",
    good: "Good",
    inaccuracy: "Inaccuracy",
    mistake: "Mistake",
    blunder: "Blunder",
};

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

// The Lichess name of the position on the board (the deepest named position up to it), and once
// the game has gone past its last named position, quieter: "Left the catalog after 7...♘f6".
// Two lines are kept on phones and one from sm, so stepping doesn't move the board.
function OpeningName({
    names,
    plies,
    pos,
}: {
    names: NameMap | null | undefined;
    plies: ReplayPly[];
    pos: number;
}) {
    const deepest = useMemo(() => (names ? openingOf(names, plies) : null), [names, plies]);
    const here = names && pos > 0 ? openingOf(names, plies, pos) : null;
    let body: React.ReactNode = "\u00a0";
    if (deepest && pos > deepest.ply) {
        const p = deepest.ply - 1;
        body = (
            <span className="text-faint-foreground">
                {deepest.name}. Left the catalog after{" "}
                <Numbered ply={p} san={plies[p]?.san ?? ""} />.
            </span>
        );
    } else if (here) {
        body = here.name;
    }
    return (
        <p
            className="mt-2 line-clamp-2 min-h-12 text-muted-foreground sm:line-clamp-1 sm:min-h-6"
            title={deepest && pos > deepest.ply ? deepest.name : (here?.name ?? undefined)}
        >
            {body}
        </p>
    );
}

// At the move that left the line: what was played, what the line plays, and practising it.
function ExitCallout({
    v,
    lineKey,
    children,
}: {
    v: GameVerdict;
    lineKey: string | null;
    children?: React.ReactNode;
}) {
    const ply = v.leftPly!;
    if (v.leftBy === "opponent") {
        return (
            <div className="animate-fade-in">
                <p className="max-w-[60ch] font-serif text-xl leading-[1.6] text-muted-foreground">
                    Your opponent left the book here with{" "}
                    <Numbered ply={ply} san={v.played ?? ""} />.
                </p>
                {children}
            </div>
        );
    }
    return (
        <div className="animate-fade-in">
            <p className="max-w-[60ch] font-serif text-xl leading-[1.6]">
                Here you played <Numbered ply={ply} san={v.played ?? ""} />. The line plays{" "}
                <Numbered ply={ply} san={v.expected ?? ""} className="text-primary" />.
            </p>
            {children}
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

// Anywhere else: the move on the board, its verdict, and a way back to the exit.
function Position({
    ply,
    last,
    side,
    exit,
    just,
    onExit,
}: {
    ply: number;
    last: ReplayPly | null;
    side: Color;
    exit: number | null;
    just: Judgement | null;
    onExit: () => void;
}) {
    const mine = last !== null && ((ply - 1) % 2 === 0) === (side === "white");
    const glyph = just ? GLYPH[just.verdict] : undefined;
    return (
        <div>
            {last ? (
                <p className="font-display text-3xl leading-none sm:text-4xl">
                    <span className="mr-2 text-muted-foreground">
                        {moveNo(ply - 1)}.{(ply - 1) % 2 === 1 ? ".." : ""}
                    </span>
                    <Move san={last.san} className={mine ? "text-primary" : undefined} />
                    {glyph && <span aria-hidden>{glyph}</span>}
                </p>
            ) : (
                <p className="text-muted-foreground">The starting position.</p>
            )}
            {last && <JustPlayed j={just} ply={ply - 1} san={last.san} mine={mine} />}
            {exit !== null && (
                <Button variant="ghost" onClick={onExit} className="-ml-3 mt-3 max-sm:h-11">
                    Go to where the game left the line
                </Button>
            )}
        </div>
    );
}

// The verdict on the move just played (0-based `ply`), and for a mistake or blunder what was
// better: "You played 9...♕b6?. Better was 9...♘f6 (+0.2 instead of −1.1)."
function JustPlayed({
    j,
    ply,
    san,
    mine,
}: {
    j: Judgement | null;
    ply: number;
    san: string;
    mine: boolean;
}) {
    if (!j) return null;
    const bad = j.verdict === "mistake" || j.verdict === "blunder";
    return (
        <div className="mt-3 animate-fade-in">
            <p
                className={cn(
                    "text-sm font-medium",
                    !mine
                        ? "text-faint-foreground"
                        : bad
                          ? "text-destructive"
                          : "text-muted-foreground",
                )}
            >
                {mine
                    ? VERDICT_WORD[j.verdict]
                    : `Your opponent's move: ${VERDICT_WORD[j.verdict].toLowerCase()}`}
            </p>
            {j.better && (
                <p
                    className={cn(
                        "mt-1 max-w-[60ch] font-serif text-lg leading-[1.6]",
                        !mine && "text-muted-foreground",
                    )}
                >
                    {mine ? "You" : "Your opponent"} played{" "}
                    <Numbered ply={ply} san={`${san}${GLYPH[j.verdict] ?? ""}`} />. Better was{" "}
                    <Numbered
                        ply={ply}
                        san={j.better.san}
                        className={mine ? "text-primary" : undefined}
                    />{" "}
                    ({j.better.best} instead of {j.better.played}).
                </p>
            )}
        </div>
    );
}

// The moves in numbered pairs, every one clickable. The learner's moves that still followed the
// line are in the accent; the move that left it is underlined; a move judged an inaccuracy,
// mistake or blunder carries "?!", "?" or "??" (the opponent's quieter), with the word for
// screen readers. Only the list scrolls to keep the current move in view (scrollIntoView would
// drag the page on phones; see move-list.tsx).
function GameMoves({
    plies,
    pos,
    side,
    inBook,
    exit,
    leftBy,
    judgements,
    onJump,
}: {
    plies: ReplayPly[];
    pos: number;
    side: Color;
    inBook: number;
    exit: number | null;
    leftBy: "you" | "opponent" | null;
    judgements: (Judgement | null)[];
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
                        const j = judgements[i];
                        const glyph = j ? GLYPH[j.verdict] : undefined;
                        const label = [
                            p.san,
                            glyph && j ? VERDICT_WORD[j.verdict].toLowerCase() : null,
                            isExit
                                ? leftBy === "you"
                                    ? "you left the line"
                                    : "your opponent left the book"
                                : null,
                        ].filter(Boolean);
                        return (
                            <button
                                key={i}
                                ref={isCurrent ? current : undefined}
                                type="button"
                                onClick={() => onJump(i + 1)}
                                aria-current={isCurrent ? "step" : undefined}
                                aria-label={label.length > 1 ? label.join(", ") : undefined}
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
                                {glyph && (
                                    <span
                                        aria-hidden
                                        className={cn(
                                            "ml-0.5 font-sans text-sm",
                                            !mine
                                                ? "text-faint-foreground"
                                                : j?.verdict === "inaccuracy"
                                                  ? "text-muted-foreground"
                                                  : "text-destructive",
                                        )}
                                    >
                                        {glyph}
                                    </span>
                                )}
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
    const href = useContext(BackHref);
    return (
        <Link
            href={href}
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
