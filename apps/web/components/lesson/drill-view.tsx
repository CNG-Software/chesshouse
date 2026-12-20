"use client";

// Drill mode: the learner plays their side of the line from memory; the app answers with the
// opponent's moves. A wrong (legal) move is a mistake; the second wrong try on the same move
// shows the answer as an arrow (counted as revealed). Finishing grades the line in FSRS
// (lib/progress.ts) and shows when it comes back.
//
// With `alternatives` (the repertoire drill), the drill is blind: the line isn't named until the
// end, and a learner move that continues any other starred line of the same side is accepted
// and switches the drill to that line (lib/repertoire-drill.ts).
//
// Every learner move with a wrong try or a shown answer is reported as missed, and becomes or
// stays a trouble spot. With `practice`, the drill is a short run around one trouble spot: it
// starts two learner moves before it and ends one learner move after it, and it updates the
// trouble spots only (recordPractice), never the line's FSRS card.
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, Lightbulb, RotateCcw } from "lucide-react";
import type { Line, Side, Step } from "@chesshouse/openings";
import { lineKey } from "@chesshouse/openings/keys";
import { newGame, tryMove, uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move } from "@/components/figurine";
import { MoveList } from "@/components/lesson/move-list";
import { PlyTicks } from "@/components/lesson/ply-ticks";
import { Button } from "@/components/ui/button";
import {
    markOpened,
    readProgress,
    recordDrill,
    recordPractice,
    statusOf,
    type MoveRef,
} from "@/lib/progress";
import { continuation, type DrillTarget } from "@/lib/repertoire-drill";
import { play } from "@/lib/sound";
import { statusLabel } from "@/lib/status";
import { cn } from "@/lib/utils";

const OPPONENT_DELAY_MS = 550;

type Props = {
    slug: string;
    side: Side;
    line: Line;
    openingName: string;
    // Review queue: replaces "Back to opening" with a next-line button.
    next?: { label: string; onClick: () => void };
    // Repertoire drill: every starred line of the same side, the current one included.
    alternatives?: DrillTarget[];
    // A short practice run around the trouble spot at this ply (an index into line.steps).
    practice?: { ply: number };
    // Practice result: "Drill the whole line" calls this instead of linking to the drill page,
    // when the drill page itself is showing the practice run.
    onWholeLine?: () => void;
};

// "9..." for Black's ninth move, "12." for White's twelfth; `i` is an index into line.steps.
function moveNumber(i: number, color: Side): string {
    return `${Math.floor(i / 2) + 1}.${color === "black" ? ".." : ""}`;
}

function NumberedMove({ step, index }: { step: Pick<Step, "san" | "color">; index: number }) {
    return (
        <span className="whitespace-nowrap">
            {moveNumber(index, step.color)}
            <Move san={step.san} />
        </span>
    );
}

// The practice window around a trouble spot: start at the learner move two learner moves
// earlier (or at the very start), finish after the learner move that follows it.
function practiceWindow(steps: Step[], side: Side, ply: number): { from: number; to: number } {
    const mine = steps.flatMap((s, i) => (s.color === side ? [i] : []));
    const k = mine.indexOf(ply);
    const from = k >= 2 ? mine[k - 2]! : 0;
    const after = mine[k + 1];
    return { from, to: after === undefined ? steps.length : after + 1 };
}

type PracticeOutcome = {
    clean: boolean; // the whole run was right first time
    troubleMissed: boolean; // the trouble move itself was missed
    othersMissed: number; // other moves in the window that slipped
    hadSpot: boolean; // it was a trouble spot when the run started
    left: boolean; // it is no longer a trouble spot
    streak: number; // clean passes so far, when it still is one
};

export function DrillView(props: Props) {
    const [run, setRun] = useState(0);
    return <Drill key={run} {...props} onRetry={() => setRun((r) => r + 1)} />;
}

function Drill({
    side,
    next,
    alternatives,
    practice,
    onWholeLine,
    onRetry,
    ...start
}: Props & { onRetry: () => void }) {
    const blind = alternatives !== undefined;
    // The line being drilled. In a repertoire drill it can switch to another starred line; the
    // moves played so far are the same in both, so step indices carry over.
    const [target, setTarget] = useState(start);
    const { slug, line, openingName } = target;
    const steps = line.steps;
    const window_ = practice
        ? practiceWindow(steps, side, practice.ply)
        : { from: 0, to: steps.length };
    const trouble = practice ? steps[practice.ply] : undefined;
    const [ply, setPly] = useState(window_.from);
    const [mistakes, setMistakes] = useState(0);
    const [revealed, setRevealed] = useState(0);
    const [tries, setTries] = useState(0); // wrong tries on the current move
    const [hint, setHint] = useState(false);
    const [flash, setFlash] = useState<{ square: string; good: boolean } | null>(null);
    const recorded = useRef(false);
    const [shake, setShake] = useState(0); // bumps on each wrong move, restarting the shake
    const [nextReview, setNextReview] = useState<string | null>(null);
    // Learner plies missed in this run: a legal wrong move, or the answer shown.
    const missedPlies = useRef(new Set<number>());
    const [added, setAdded] = useState<MoveRef[]>([]); // full drill: missed moves now spots
    const [outcome, setOutcome] = useState<PracticeOutcome | null>(null);

    const done = ply >= window_.to;
    const expected = steps[ply];
    const myTurn = !done && expected?.color === side;
    const fen = ply > 0 ? steps[ply - 1]!.fenAfter : steps[0]!.fenBefore;
    const last = ply > 0 ? steps[ply - 1]! : null;
    // The explanation shown is the latest move the learner made (or, at the start, none).
    // A practice run explains only the moves played in it.
    const explained =
        [...steps.slice(window_.from, ply)].reverse().find((s) => s.color === side) ?? null;

    useEffect(() => markOpened(slug), [slug]);

    // The opponent replies on its own after a short pause.
    useEffect(() => {
        if (done || myTurn) return;
        const id = setTimeout(
            () => setPly((p) => p + 1),
            ply === window_.from ? 300 : OPPONENT_DELAY_MS,
        );
        return () => clearTimeout(id);
    }, [done, myTurn, ply, window_.from]);

    useEffect(() => {
        if (!flash) return;
        const id = setTimeout(() => setFlash(null), 700);
        return () => clearTimeout(id);
    }, [flash]);

    useEffect(() => {
        if (!done || recorded.current) return;
        recorded.current = true;
        const key = lineKey(slug, line.id);
        const ref = (i: number): MoveRef => ({ ply: i, uci: steps[i]!.uci, san: steps[i]!.san });
        const played: MoveRef[] = [];
        for (let i = window_.from; i < window_.to; i++) {
            if (steps[i]!.color === side) played.push(ref(i));
        }
        const missed = [...missedPlies.current].sort((a, b) => a - b).map(ref);
        if (practice) {
            const id = String(practice.ply);
            const hadSpot = Boolean(readProgress().lines[key]?.trouble?.spots[id]);
            recordPractice(key, { missed, played });
            const spot = readProgress().lines[key]?.trouble?.spots[id];
            setOutcome({
                clean: missed.length === 0,
                troubleMissed: missedPlies.current.has(practice.ply),
                othersMissed: missed.filter((m) => m.ply !== practice.ply).length,
                hadSpot,
                left: !spot,
                streak: spot?.clean ?? 0,
            });
            return;
        }
        recordDrill(key, { mistakes, revealed, missed, played });
        const now = new Date();
        const after = readProgress().lines[key];
        setNextReview(statusLabel(statusOf(after, now), now));
        setAdded(missed.filter((m) => after?.trouble?.spots[String(m.ply)]));
    }, [done, slug, line.id, steps, side, practice, window_.from, window_.to, mistakes, revealed]);

    function onMove(from: string, to: string, promotion?: string): boolean {
        if (!myTurn || !expected) return false;
        const uci = `${from}${to}${promotion ?? ""}`;
        const other =
            uci !== expected.uci && alternatives
                ? continuation(
                      alternatives,
                      steps.slice(0, ply).map((s) => s.uci),
                      uci,
                  )
                : null;
        if (uci === expected.uci || other) {
            if (other) setTarget(other);
            setPly((p) => p + 1);
            setTries(0);
            setHint(false);
            setFlash({ square: to, good: true });
            return true;
        }
        // Illegal drops just snap back; only a legal but wrong move counts as a mistake.
        if (!tryMove(newGame(fen), { from, to, promotion: promotion as never })) return false;
        missedPlies.current.add(ply);
        setMistakes((m) => m + 1);
        play("wrong");
        setShake((n) => n + 1);
        navigator.vibrate?.(30);
        setFlash({ square: to, good: false });
        const t = tries + 1;
        setTries(t);
        if (t >= 2 && !hint) reveal();
        return false;
    }

    function reveal() {
        if (hint) return;
        missedPlies.current.add(ply);
        setHint(true);
        setRevealed((r) => r + 1);
    }

    const hintArrow =
        hint && expected ? [{ ...uciSquares(expected.uci), color: "Y" as const }] : [];
    const lessonArrows = !myTurn || done ? [] : hintArrow;

    return (
        <div className="grid gap-3 sm:gap-6 lg:grid-cols-[minmax(0,34rem)_1fr] lg:gap-10">
            <div className="lesson-board">
                <BoardFrame
                    className={cn(done && mistakes === 0 && revealed === 0 && "animate-inlay")}
                >
                    <LazyBoard
                        fen={fen}
                        orientation={side}
                        interactive={myTurn}
                        lastMove={last ? uciSquares(last.uci) : null}
                        arrows={lessonArrows}
                        flash={flash}
                        onMove={onMove}
                    />
                </BoardFrame>
                <div className="mt-2 flex items-center justify-between gap-3 text-sm sm:mt-6">
                    {blind ? <span /> : <PlyTicks steps={steps} upTo={ply} side={side} />}
                    {!done && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-11 sm:h-8"
                            onClick={reveal}
                            disabled={!myTurn || hint}
                        >
                            <Lightbulb aria-hidden /> Show me
                        </Button>
                    )}
                </div>
            </div>

            <div className="flex flex-col gap-4">
                {done && practice && trouble ? (
                    outcome && (
                        <PracticeResult
                            outcome={outcome}
                            trouble={trouble}
                            index={practice.ply}
                            plans={line.plans}
                            drillHref={`/openings/${slug}/${line.id}/drill`}
                            onWholeLine={onWholeLine}
                            onRetry={onRetry}
                        />
                    )
                ) : done ? (
                    <Result
                        mistakes={mistakes}
                        revealed={revealed}
                        nextReview={nextReview}
                        reveal={blind ? `That was the ${line.name}, ${openingName}.` : null}
                        added={added}
                        plans={line.plans}
                        slug={slug}
                        openingName={openingName}
                        next={next}
                        onRetry={onRetry}
                    />
                ) : (
                    <section
                        key={shake}
                        className={cn("min-h-52", shake > 0 && "animate-shake")}
                        aria-live="polite"
                    >
                        <p className={myTurn ? "text-primary" : "text-muted-foreground"}>
                            {myTurn
                                ? tries > 0
                                    ? hint
                                        ? "Play the arrowed move"
                                        : "Not quite. One more try"
                                    : "Your move"
                                : "Your opponent replies…"}
                        </p>
                        {explained ? (
                            <>
                                <p
                                    key={explained.ply}
                                    className="mt-1 flex animate-fade-in items-center gap-3 font-display text-2xl sm:mt-2 sm:text-4xl"
                                >
                                    <Check className="size-5 text-success sm:size-6" aria-hidden />
                                    <span>
                                        <span className="mr-2 text-muted-foreground">
                                            {Math.ceil(explained.ply / 2)}.
                                            {explained.color === "black" ? ".." : ""}
                                        </span>
                                        <Move san={explained.san} />
                                    </span>
                                </p>
                                <p className="mt-2 max-w-[58ch] font-serif text-lg leading-relaxed text-foreground/90 sm:mt-3 sm:text-xl">
                                    {explained.comment}
                                </p>
                            </>
                        ) : (
                            <p className="mt-2 max-w-[50ch] font-serif text-xl leading-snug sm:mt-3 sm:text-2xl">
                                {practice && trouble ? (
                                    <>
                                        Practise{" "}
                                        <NumberedMove step={trouble} index={practice.ply} />
                                        {window_.from < practice.ply - 3
                                            ? " from a few moves earlier."
                                            : window_.from < practice.ply - 1
                                              ? " from a move earlier."
                                              : "."}
                                    </>
                                ) : blind ? (
                                    "Play your repertoire from memory. Your opponent's moves decide the line."
                                ) : (
                                    `Play the ${line.name} from memory. Each move you get right shows why it is played.`
                                )}
                            </p>
                        )}
                    </section>
                )}
                <section className="rounded-lg border border-border p-3">
                    <MoveList steps={steps} upTo={ply} side={side} hideFuture={!done} />
                </section>
                <p className="text-sm text-muted-foreground">
                    {mistakes === 0
                        ? "No mistakes so far."
                        : `${mistakes} ${mistakes === 1 ? "mistake" : "mistakes"} so far.`}
                    {revealed > 0 &&
                        ` ${revealed} ${revealed === 1 ? "move was" : "moves were"} shown.`}
                </p>
            </div>
        </div>
    );
}

function Result({
    mistakes,
    revealed,
    nextReview,
    reveal,
    added,
    plans,
    slug,
    openingName,
    next,
    onRetry,
}: {
    mistakes: number;
    revealed: number;
    nextReview: string | null;
    reveal: string | null;
    added: MoveRef[];
    plans: string;
    slug: string;
    openingName: string;
    next?: Props["next"];
    onRetry: () => void;
}) {
    const perfect = mistakes === 0 && revealed === 0;
    const title = perfect
        ? "Perfect"
        : revealed > 0 || mistakes >= 2
          ? "Keep at it"
          : "Nearly there";
    const body = perfect
        ? "Every move from memory. This line will come back later, spaced further apart each time."
        : revealed > 0 || mistakes >= 2
          ? "This line comes back soon so it sticks. Watching the walkthrough again can help."
          : "One slip. It'll come back a little sooner than a clean run would.";
    return (
        <section className="animate-fade-in" aria-live="polite">
            <h2 className="flex items-center gap-3 font-display text-4xl sm:text-5xl">
                {perfect && <Check className="size-7 text-success sm:size-8" aria-hidden />}
                {title}
            </h2>
            {reveal && <p className="mt-2 font-serif text-2xl">{reveal}</p>}
            {nextReview && <p className="mt-1 text-muted-foreground">{nextReview}</p>}
            <p className="mt-4 max-w-[58ch] font-serif text-xl leading-relaxed text-foreground/90">
                {body}
            </p>
            {added.length > 0 && (
                <p className="mt-2 text-muted-foreground">
                    Now in your trouble spots:{" "}
                    {added.map((m, i) => (
                        <span key={m.ply}>
                            {i > 0 && ", "}
                            <NumberedMove
                                step={{ san: m.san, color: m.ply % 2 === 0 ? "white" : "black" }}
                                index={m.ply}
                            />
                        </span>
                    ))}
                    .
                </p>
            )}
            <div className="mt-6 border-l-2 border-primary pl-5">
                <h3 className="font-display text-2xl">Plans from here</h3>
                <p className="mt-1 max-w-[58ch] font-serif text-lg leading-relaxed text-foreground/90">
                    {plans}
                </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
                {next ? (
                    <Button onClick={next.onClick}>{next.label}</Button>
                ) : (
                    <Button asChild>
                        <Link href={`/openings/${slug}`}>Back to the {openingName}</Link>
                    </Button>
                )}
                <Button variant="ghost" onClick={onRetry}>
                    <RotateCcw aria-hidden /> Drill again
                </Button>
            </div>
        </section>
    );
}

function PracticeResult({
    outcome,
    trouble,
    index,
    plans,
    drillHref,
    onWholeLine,
    onRetry,
}: {
    outcome: PracticeOutcome;
    trouble: Step;
    index: number;
    plans: string;
    drillHref: string;
    onWholeLine?: () => void;
    onRetry: () => void;
}) {
    // The title and first sentence are about the trouble move; slips elsewhere get their own.
    const fixed = !outcome.troubleMissed;
    const move = <NumberedMove step={trouble} index={index} />;
    let body: ReactNode;
    if (outcome.troubleMissed) {
        body = outcome.hadSpot ? (
            <>{move} stays in your trouble spots for now. Practise it again in a while.</>
        ) : (
            <>{move} is a trouble spot now. Practise it again in a while.</>
        );
    } else if (!outcome.hadSpot || outcome.left) {
        body = outcome.hadSpot ? (
            <>{move} has left your trouble spots.</>
        ) : (
            <>{move} from memory.</>
        );
    } else {
        body = <>Get {move} right once more and it leaves your trouble spots.</>;
    }
    const others =
        outcome.othersMissed === 0
            ? null
            : outcome.othersMissed === 1
              ? "Another move slipped, so it's a trouble spot now."
              : "Other moves slipped, so they're trouble spots now.";
    return (
        <section className="animate-fade-in" aria-live="polite">
            <h2 className="flex items-center gap-3 font-display text-4xl sm:text-5xl">
                {fixed && <Check className="size-7 text-success sm:size-8" aria-hidden />}
                {/* "Fixed" only once the spot has actually cleared (or there was none). */}
                {!fixed ? "Still tricky" : outcome.left || !outcome.hadSpot ? "Fixed" : "Got it"}
            </h2>
            <p className="mt-4 max-w-[58ch] font-serif text-xl leading-relaxed text-foreground/90">
                {body}
            </p>
            {others && <p className="mt-2 text-muted-foreground">{others}</p>}
            <div className="mt-6 border-l-2 border-primary pl-5">
                <h3 className="font-display text-2xl">Plans from here</h3>
                <p className="mt-1 max-w-[58ch] font-serif text-lg leading-relaxed text-foreground/90">
                    {plans}
                </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
                <Button asChild>
                    <Link href="/review">Back to Review</Link>
                </Button>
                <Button variant="ghost" onClick={onRetry}>
                    <RotateCcw aria-hidden /> Practise again
                </Button>
                {onWholeLine ? (
                    <Button variant="ghost" onClick={onWholeLine}>
                        Drill the whole line
                    </Button>
                ) : (
                    <Button variant="ghost" asChild>
                        <Link href={drillHref}>Drill the whole line</Link>
                    </Button>
                )}
            </div>
        </section>
    );
}
