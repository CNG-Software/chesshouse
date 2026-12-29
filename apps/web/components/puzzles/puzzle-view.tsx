"use client";

// One puzzle. The opponent's move plays, then the learner finds every move of the solution and
// the app answers in between. Feedback is Drill's (components/lesson/drill-view.tsx): an illegal
// drop just snaps back; a legal wrong move shakes, and the second one, or "Show me", draws the
// answer, which the learner then plays. On the last move any checkmate counts (`mates`).
//
// The result is recorded once (lib/progress.ts recordPuzzle): a miss as soon as it happens, so
// leaving early doesn't lose it, a clean solve with the last move. The puzzle's idea shows only
// at the end. The buttons sit in one row right under the board in every state, so
// nothing moves between the prompt and the answer. Give it `key={puzzle.id}`.
import { useEffect, useRef, useState } from "react";
import { Check, Lightbulb } from "lucide-react";
import type { Puzzle, PuzzleStep, Side } from "@chesshouse/openings";
import { newGame, tryMove, uciSquares, type AppliedMove } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move } from "@/components/figurine";
import { SoftButton } from "@/components/games/soft-button";
import { comesBack } from "@/components/puzzles/puzzle-text";
import { Button } from "@/components/ui/button";
import { readProgress, recordPuzzle } from "@/lib/progress";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

const FIRST_MOVE_DELAY_MS = 700;
const REPLY_DELAY_MS = 550;

// From lg up the board shrinks with a short window, so the row under it stays in view.
const LAYOUT =
    "grid gap-3 sm:gap-6 lg:grid-cols-[min(34rem,max(20rem,calc(100svh-17rem)))_1fr] lg:gap-10";
const ACTIONS = "mt-5 flex min-h-11 items-center justify-between gap-3 text-sm sm:mt-6";

const sideName = (side: Side) => (side === "white" ? "White" : "Black");

// The move's number in the game, from the FEN's last field: "12." or "12...".
function moveNumber(step: PuzzleStep): string {
    return `${step.fenBefore.split(" ")[5] ?? "1"}.${step.color === "black" ? ".." : ""}`;
}

export function PuzzleView({
    puzzle,
    next,
    onSolved,
}: {
    puzzle: Puzzle;
    next: { label: string; onClick: () => void };
    // clean: no wrong move and nothing shown.
    onSolved: (clean: boolean) => void;
}) {
    const steps = puzzle.steps;
    const side: Side = steps[0]!.color === "white" ? "black" : "white";
    const opponent = sideName(steps[0]!.color);
    const [at, setAt] = useState(0); // steps on the board
    const [tries, setTries] = useState(0); // wrong tries at the current move
    const [hint, setHint] = useState(false);
    const [clean, setClean] = useState(true);
    const [shake, setShake] = useState(0); // bumps on each wrong move, restarting the shake
    const [flash, setFlash] = useState<{ square: string; good: boolean } | null>(null);
    // The checkmate the learner found instead of the listed one.
    const [otherMate, setOtherMate] = useState<AppliedMove | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const nextButton = useRef<HTMLButtonElement>(null);

    const done = at >= steps.length;
    const expected = steps[at];
    const myTurn = expected?.color === side;
    const last = otherMate ?? steps[at - 1] ?? null;
    const fen = last?.fenAfter ?? steps[0]!.fenBefore;

    // The opponent moves on its own after a short pause. The first one waits for the board's
    // code too, or the move would be over before the board appears.
    useEffect(() => {
        if (done || myTurn) return;
        let id: ReturnType<typeof setTimeout> | undefined;
        let live = true;
        const start = () => {
            if (!live) return;
            id = setTimeout(
                () => setAt((n) => n + 1),
                at === 0 ? FIRST_MOVE_DELAY_MS : REPLY_DELAY_MS,
            );
        };
        if (at === 0) import("@/components/board/board").then(start, start);
        else start();
        return () => {
            live = false;
            clearTimeout(id);
        };
    }, [done, myTurn, at]);

    useEffect(() => {
        if (!flash) return;
        const id = setTimeout(() => setFlash(null), 700);
        return () => clearTimeout(id);
    }, [flash]);

    useEffect(() => {
        if (done) nextButton.current?.focus();
    }, [done]);

    function onMove(from: string, to: string, promotion?: string): boolean {
        if (!myTurn || !expected) return false;
        const uci = `${from}${to}${promotion ?? ""}`;
        const isLast = at === steps.length - 1;
        const listed = uci === expected.uci;
        // Illegal drops just snap back; only a legal but wrong move counts.
        const move = tryMove(newGame(fen), { from, to, promotion: promotion as never });
        if (!move) return false;
        if (listed || (isLast && expected.mates?.includes(uci))) {
            if (!listed) setOtherMate(move);
            setAt(at + 1);
            setTries(0);
            setHint(false);
            setFlash({ square: to, good: true });
            if (isLast) finish();
            return true;
        }
        miss();
        play("wrong");
        setShake((n) => n + 1);
        navigator.vibrate?.(30);
        setFlash({ square: to, good: false });
        setTries(tries + 1);
        if (tries >= 1) setHint(true);
        return false;
    }

    // The first wrong move or shown answer decides the result.
    function miss() {
        if (!clean) return;
        setClean(false);
        recordPuzzle({ id: puzzle.id, slug: puzzle.slug, clean: false });
    }

    function finish() {
        const before = readProgress().puzzles?.[puzzle.id];
        if (clean) recordPuzzle({ id: puzzle.id, slug: puzzle.slug, clean: true });
        const mark = readProgress().puzzles?.[puzzle.id];
        const when = comesBack(mark, new Date());
        setNote(
            when
                ? `It ${clean && mark?.step === 1 ? "still comes" : "comes"} back ${
                      clean && mark?.step === 2 ? `once more ${when}` : when
                  }.`
                : clean && before?.step === 2 && mark?.step === 0
                  ? "That clears it. It won't come back."
                  : null,
        );
        onSolved(clean);
    }

    function reveal() {
        setHint(true);
        miss();
    }

    return (
        <div className={LAYOUT}>
            <div className="lesson-board">
                <BoardFrame>
                    <LazyBoard
                        fen={fen}
                        orientation={side}
                        interactive={myTurn}
                        lastMove={last ? uciSquares(last.uci) : null}
                        arrows={hint && myTurn ? [{ ...uciSquares(expected.uci), color: "Y" }] : []}
                        flash={flash}
                        onMove={onMove}
                    />
                </BoardFrame>
                <div className={ACTIONS}>
                    {done ? (
                        <>
                            <Button ref={nextButton} className="max-sm:h-11" onClick={next.onClick}>
                                {next.label}
                            </Button>
                            <a
                                href={puzzle.gameUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
                            >
                                See the game on Lichess
                            </a>
                        </>
                    ) : (
                        <SoftButton
                            variant="ghost"
                            size="sm"
                            className="ml-auto h-11 sm:h-8"
                            onClick={reveal}
                            off={!myTurn || hint}
                        >
                            <Lightbulb aria-hidden /> Show me
                        </SoftButton>
                    )}
                </div>
            </div>

            <section className="min-h-52" aria-live="polite" aria-label="Puzzle">
                {done ? (
                    <div className="animate-fade-in">
                        <Result
                            puzzle={puzzle}
                            side={side}
                            clean={clean}
                            note={note}
                            otherMate={otherMate}
                        />
                    </div>
                ) : (
                    <div key={shake} className={cn(shake > 0 && "animate-shake")}>
                        <p className={tries > 0 ? "text-primary" : "text-muted-foreground"}>
                            {!myTurn ? (
                                at === 0 ? (
                                    `${opponent} moves…`
                                ) : (
                                    `Right. ${opponent} replies…`
                                )
                            ) : tries > 0 ? (
                                hint ? (
                                    "Not quite."
                                ) : (
                                    "Not quite. One more try."
                                )
                            ) : (
                                <>
                                    {opponent} played <NumberedMove step={steps[at - 1]!} />
                                </>
                            )}
                        </p>
                        {myTurn && (
                            <p className="mt-1 animate-fade-in font-serif text-xl leading-snug sm:mt-2 sm:text-2xl">
                                {hint
                                    ? "Play the arrowed move."
                                    : `${sideName(side)} to play. Find the ${at > 1 ? "next" : "best"} move.`}
                            </p>
                        )}
                    </div>
                )}
            </section>
        </div>
    );
}

function NumberedMove({ step }: { step: PuzzleStep }) {
    return (
        <span className="whitespace-nowrap">
            {moveNumber(step)}
            <Move san={step.san} />
        </span>
    );
}

function Result({
    puzzle,
    side,
    clean,
    note,
    otherMate,
}: {
    puzzle: Puzzle;
    side: Side;
    clean: boolean;
    note: string | null;
    otherMate: AppliedMove | null;
}) {
    return (
        <>
            <h2 className="flex items-center gap-2 font-display text-2xl leading-tight sm:gap-3 sm:text-4xl">
                {clean ? (
                    <>
                        <Check className="size-5 text-success sm:size-7" aria-hidden /> Solved
                    </>
                ) : (
                    (note ?? "Now you've seen it.")
                )}
            </h2>
            {clean && note && <p className="mt-1 text-muted-foreground">{note}</p>}
            <p className="mt-2 max-w-[58ch] font-serif text-lg leading-relaxed text-foreground/90 sm:mt-4 sm:text-xl">
                {puzzle.idea}
            </p>
            <p className="mt-2 text-[0.95rem] leading-7 sm:mt-4">
                {/* From the learner's first move: White's moves are numbered, and Black's when it
                    comes first. */}
                {puzzle.steps.slice(1).map((s, i) => (
                    <span key={i}>
                        <span className="whitespace-nowrap">
                            {(s.color === "white" || i === 0) && (
                                <span className="text-muted-foreground">
                                    {moveNumber(s)}
                                    {s.color === "white" && " "}
                                </span>
                            )}
                            <Move san={s.san} className={cn(s.color === side && "text-primary")} />
                        </span>{" "}
                    </span>
                ))}
            </p>
            {otherMate && (
                <p className="mt-1 text-sm text-muted-foreground">
                    Your <Move san={otherMate.san} /> is checkmate too.
                </p>
            )}
        </>
    );
}

// The same layout while the puzzles aren't known yet, so the page doesn't jump when they are.
export function PuzzlePlaceholder({ message }: { message?: string }) {
    return (
        <div className={LAYOUT}>
            <div className="lesson-board">
                <BoardFrame>
                    <div className="aspect-square w-full rounded bg-muted" />
                </BoardFrame>
                <div className={ACTIONS} />
            </div>
            <p className="min-h-52 text-muted-foreground" aria-live="polite">
                {message}
            </p>
        </div>
    );
}
