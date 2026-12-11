"use client";

// Drill mode: the learner plays their side of the line from memory; the app answers with the
// opponent's moves. A wrong (legal) move is a mistake; the second wrong try on the same move
// shows the answer as an arrow (counted as revealed). Finishing grades the line in FSRS
// (lib/progress.ts) and shows when it comes back.
//
// With `alternatives` (the repertoire drill), the drill is blind: the line isn't named until the
// end, and a learner move that continues any other starred line of the same side is accepted
// and switches the drill to that line (lib/repertoire-drill.ts).
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Lightbulb, RotateCcw } from "lucide-react";
import type { Line, Side } from "@chesshouse/openings";
import { lineKey } from "@chesshouse/openings/keys";
import { newGame, tryMove, uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move } from "@/components/figurine";
import { MoveList } from "@/components/lesson/move-list";
import { PlyTicks } from "@/components/lesson/ply-ticks";
import { Button } from "@/components/ui/button";
import { markOpened, readProgress, recordDrill, statusOf } from "@/lib/progress";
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
};

export function DrillView(props: Props) {
    const [run, setRun] = useState(0);
    return <Drill key={run} {...props} onRetry={() => setRun((r) => r + 1)} />;
}

function Drill({ side, next, alternatives, onRetry, ...start }: Props & { onRetry: () => void }) {
    const blind = alternatives !== undefined;
    // The line being drilled. In a repertoire drill it can switch to another starred line.
    const [target, setTarget] = useState(start);
    const { slug, line, openingName } = target;
    const steps = line.steps;
    const [ply, setPly] = useState(0);
    const [mistakes, setMistakes] = useState(0);
    const [revealed, setRevealed] = useState(0);
    const [tries, setTries] = useState(0); // wrong tries on the current move
    const [hint, setHint] = useState(false);
    const [flash, setFlash] = useState<{ square: string; good: boolean } | null>(null);
    const recorded = useRef(false);
    const [shake, setShake] = useState(0); // bumps on each wrong move, restarting the shake
    const [nextReview, setNextReview] = useState<string | null>(null);

    const done = ply === steps.length;
    const expected = steps[ply];
    const myTurn = !done && expected?.color === side;
    const fen = ply > 0 ? steps[ply - 1]!.fenAfter : steps[0]!.fenBefore;
    const last = ply > 0 ? steps[ply - 1]! : null;
    // The explanation shown is the latest move the learner made (or, at the start, none).
    const explained = [...steps.slice(0, ply)].reverse().find((s) => s.color === side) ?? null;

    useEffect(() => markOpened(slug), [slug]);

    // The opponent replies on its own after a short pause.
    useEffect(() => {
        if (done || myTurn) return;
        const id = setTimeout(() => setPly((p) => p + 1), ply === 0 ? 300 : OPPONENT_DELAY_MS);
        return () => clearTimeout(id);
    }, [done, myTurn, ply]);

    useEffect(() => {
        if (!flash) return;
        const id = setTimeout(() => setFlash(null), 700);
        return () => clearTimeout(id);
    }, [flash]);

    useEffect(() => {
        if (!done || recorded.current) return;
        recorded.current = true;
        const key = lineKey(slug, line.id);
        recordDrill(key, { mistakes, revealed });
        const now = new Date();
        setNextReview(statusLabel(statusOf(readProgress().lines[key], now), now));
    }, [done, slug, line.id, mistakes, revealed]);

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
        setHint(true);
        setRevealed((r) => r + 1);
    }

    const hintArrow =
        hint && expected ? [{ ...uciSquares(expected.uci), color: "Y" as const }] : [];
    const lessonArrows = !myTurn || done ? [] : hintArrow;

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,34rem)_1fr] lg:gap-10">
            <div className="mx-auto w-full max-w-[34rem]">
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
                <div className="mt-6 flex items-center justify-between gap-3 text-sm">
                    {blind ? <span /> : <PlyTicks steps={steps} upTo={ply} side={side} />}
                    {!done && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={reveal}
                            disabled={!myTurn || hint}
                        >
                            <Lightbulb aria-hidden /> Show me
                        </Button>
                    )}
                </div>
            </div>

            <div className="flex flex-col gap-4">
                {done ? (
                    <Result
                        mistakes={mistakes}
                        revealed={revealed}
                        nextReview={nextReview}
                        reveal={blind ? `That was the ${line.name}, ${openingName}.` : null}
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
                                    className="mt-2 flex animate-fade-in items-center gap-3 font-display text-4xl"
                                >
                                    <Check className="size-6 text-success" aria-hidden />
                                    <span>
                                        <span className="mr-2 text-muted-foreground">
                                            {Math.ceil(explained.ply / 2)}.
                                            {explained.color === "black" ? ".." : ""}
                                        </span>
                                        <Move san={explained.san} />
                                    </span>
                                </p>
                                <p className="mt-3 max-w-[58ch] font-serif text-xl leading-relaxed text-foreground/90">
                                    {explained.comment}
                                </p>
                            </>
                        ) : (
                            <p className="mt-3 max-w-[50ch] font-serif text-2xl leading-snug">
                                {blind
                                    ? "Play your repertoire from memory. Your opponent's moves decide the line."
                                    : `Play the ${line.name} from memory. Each move you get right shows why it is played.`}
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
            <h2 className="flex items-center gap-3 font-display text-5xl">
                {perfect && <Check className="size-8 text-success" aria-hidden />}
                {title}
            </h2>
            {reveal && <p className="mt-2 font-serif text-2xl">{reveal}</p>}
            {nextReview && <p className="mt-1 text-muted-foreground">{nextReview}</p>}
            <p className="mt-4 max-w-[58ch] font-serif text-xl leading-relaxed text-foreground/90">
                {body}
            </p>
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
