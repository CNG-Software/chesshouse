"use client";

// The landing page's one orchestrated moment: a board that teaches. It plays a real lesson
// line move by move, with the reason for each move underneath, then stops and hands the
// visitor a move to play. That *is* the product, shown rather than described.
// Pauses while hovered or focused. With reduced motion it never plays itself; the visitor
// steps through with "Next move".
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Line } from "@chesshouse/openings";
import { newGame, tryMove, uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move } from "@/components/figurine";
import { Button } from "@/components/ui/button";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

const STEP_MS = 2800;
const WAIT_FOR_VISITOR_MS = 9000;

type Phase = "auto" | "yours" | "solved" | "end";

export function TeachingBoard({
    slug,
    line,
    yourTurnAt,
}: {
    slug: string;
    line: Line;
    // The ply the visitor is asked to play (1-based index into line.steps).
    yourTurnAt: number;
}) {
    const steps = line.steps;
    const [ply, setPly] = useState(0);
    const [phase, setPhase] = useState<Phase>("auto");
    const [held, setHeld] = useState(false); // hovered or focused
    const [paused, setPaused] = useState(false);
    const [wrong, setWrong] = useState<string | null>(null);
    const [flash, setFlash] = useState<{ square: string; good: boolean } | null>(null);
    const reduced = useReducedMotion();

    const step = ply > 0 ? steps[ply - 1]! : null;
    const fen = step ? step.fenAfter : steps[0]!.fenBefore;
    const expected = steps[ply]; // the move that comes next
    const asking = phase === "yours" && expected;

    // Self-play. Stops at the visitor's move, at the end, and while paused or held.
    useEffect(() => {
        if (reduced || paused || held || phase === "end") return;
        if (phase === "yours") {
            // Nobody played it: show it and carry on.
            const id = setTimeout(() => {
                setPhase("auto");
                setPly((p) => p + 1);
            }, WAIT_FOR_VISITOR_MS);
            return () => clearTimeout(id);
        }
        const id = setTimeout(
            () => {
                if (ply >= steps.length) return setPhase("end");
                if (ply + 1 === yourTurnAt && phase === "auto") return setPhase("yours");
                setPly(ply + 1);
            },
            ply === 0 ? 900 : STEP_MS,
        );
        return () => clearTimeout(id);
    }, [ply, phase, paused, held, reduced, steps.length, yourTurnAt]);

    useEffect(() => {
        if (!flash) return;
        const id = setTimeout(() => setFlash(null), 600);
        return () => clearTimeout(id);
    }, [flash]);

    function onMove(from: string, to: string): boolean {
        if (!asking || !expected) return false;
        if (`${from}${to}` === expected.uci) {
            setWrong(null);
            setFlash({ square: to, good: true });
            setPhase("solved");
            setPly((p) => p + 1);
            return true;
        }
        if (!tryMove(newGame(fen), { from, to })) return false;
        play("wrong");
        setFlash({ square: to, good: false });
        setWrong(from + to);
        return false;
    }

    function next() {
        if (ply >= steps.length) return setPhase("end");
        if (phase === "yours") setPhase("auto");
        setPly(ply + 1);
        if (ply + 1 >= steps.length) setPhase("end");
    }

    function replay() {
        setPly(0);
        setPhase("auto");
        setPaused(false);
        setWrong(null);
    }

    const mineColor = "white";
    return (
        <div
            className="w-full"
            onMouseEnter={() => setHeld(true)}
            onMouseLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHeld(false)}
        >
            <BoardFrame className={cn(phase === "solved" && "animate-inlay")}>
                <LazyBoard
                    fen={fen}
                    orientation={mineColor}
                    interactive={Boolean(asking)}
                    lastMove={step ? uciSquares(step.uci) : null}
                    arrows={asking ? [] : step?.arrows}
                    highlights={asking ? [] : step?.highlights}
                    hints={asking ? [uciSquares(expected.uci).to] : []}
                    flash={flash}
                    onMove={(from, to) => onMove(from, to)}
                />
            </BoardFrame>

            <div className="mt-7 min-h-40" aria-live="polite">
                {asking ? (
                    <div key="ask" className="animate-fade-in">
                        <p className="font-serif text-2xl leading-snug">
                            Your move. Play <Move san={expected.san} className="text-primary" /> on
                            the board.
                        </p>
                        <p className="mt-2 text-muted-foreground">
                            {wrong
                                ? "Not that one. Look for the marked square."
                                : "Drag the pawn, or tap it and then tap the marked square."}
                        </p>
                    </div>
                ) : step ? (
                    <div key={ply} className="animate-fade-in">
                        <p className="font-serif text-2xl leading-snug">
                            <span className="text-muted-foreground">
                                {Math.ceil(step.ply / 2)}.{step.color === "black" ? ".." : ""}{" "}
                            </span>
                            <Move
                                san={step.san}
                                className={step.color === mineColor ? "text-primary" : undefined}
                            />
                        </p>
                        <p className="mt-2 max-w-[60ch] font-serif text-lg leading-relaxed text-foreground/90">
                            {phase === "solved" && step.ply === yourTurnAt
                                ? `${step.comment ?? ""} That's how every lesson works: the reason first, then you play it.`
                                : (step.comment ?? "The natural reply.")}
                        </p>
                    </div>
                ) : (
                    <p className="font-serif text-2xl leading-snug text-muted-foreground">
                        The Italian Game, explained as it's played.
                    </p>
                )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                {reduced && phase !== "end" ? (
                    <Button size="sm" variant="secondary" onClick={next}>
                        Next move
                    </Button>
                ) : phase !== "end" ? (
                    <Button size="sm" variant="ghost" onClick={() => setPaused((p) => !p)}>
                        {paused ? "Play" : "Pause"}
                    </Button>
                ) : null}
                {(phase === "end" || ply > 0) && (
                    <Button size="sm" variant="ghost" onClick={replay}>
                        Replay
                    </Button>
                )}
                {(phase === "solved" || phase === "end") && (
                    <Button size="sm" asChild>
                        <Link href={`/openings/${slug}/${line.id}/learn`}>Start this lesson</Link>
                    </Button>
                )}
            </div>
        </div>
    );
}

function useReducedMotion(): boolean {
    const [reduced, setReduced] = useState(false);
    useEffect(() => {
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        setReduced(mq.matches);
        const on = () => setReduced(mq.matches);
        mq.addEventListener("change", on);
        return () => mq.removeEventListener("change", on);
    }, []);
    return reduced;
}
