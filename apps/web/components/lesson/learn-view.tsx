"use client";

// Guided mode: step through a line one move at a time and read why each move is played, or
// press Play and let it narrate itself. Reaching the end marks the line as learned.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import type { Line, Side } from "@chesshouse/openings";
import { lineKey } from "@chesshouse/openings/keys";
import { uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move } from "@/components/figurine";
import { MoveList } from "@/components/lesson/move-list";
import { PlyTicks } from "@/components/lesson/ply-ticks";
import { Button } from "@/components/ui/button";
import { markLearned, markOpened } from "@/lib/progress";

const NARRATE_MS = 3200;

export function LearnView({ slug, side, line }: { slug: string; side: Side; line: Line }) {
    const [ply, setPly] = useState(0);
    const [playing, setPlaying] = useState(false);
    const total = line.steps.length;
    const step = ply > 0 ? line.steps[ply - 1]! : null;
    const fen = step ? step.fenAfter : line.steps[0]!.fenBefore;
    const atEnd = ply === total;

    const go = useCallback((p: number) => setPly(Math.max(0, Math.min(total, p))), [total]);

    useEffect(() => markOpened(slug), [slug]);

    // Narration: advance on a timer until the end.
    useEffect(() => {
        if (!playing) return;
        if (atEnd) {
            setPlaying(false);
            return;
        }
        const id = setTimeout(() => setPly((p) => p + 1), ply === 0 ? 500 : NARRATE_MS);
        return () => clearTimeout(id);
    }, [playing, ply, atEnd]);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.key === "ArrowRight") go(ply + 1);
            else if (e.key === "ArrowLeft") go(ply - 1);
            else if (e.key === "Home") go(0);
            else if (e.key === "End") go(total);
            else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
                setPlaying((p) => !p);
            } else return;
            if (e.key !== " ") setPlaying(false);
            e.preventDefault();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [go, ply, total]);

    useEffect(() => {
        if (atEnd) markLearned(lineKey(slug, line.id));
    }, [atEnd, slug, line.id]);

    const jump = (p: number) => {
        setPlaying(false);
        go(p);
    };
    const mine = step?.color === side;

    return (
        <div className="grid gap-3 sm:gap-8 lg:grid-cols-[minmax(0,34rem)_1fr] lg:gap-14">
            <div className="lesson-board">
                <BoardFrame>
                    <LazyBoard
                        fen={fen}
                        orientation={side}
                        interactive={false}
                        lastMove={step ? uciSquares(step.uci) : null}
                        arrows={step?.arrows}
                        highlights={step?.highlights}
                    />
                </BoardFrame>
                <div className="mt-2.5 flex items-center sm:mt-7">
                    <PlyTicks steps={line.steps} upTo={ply} side={side} />
                </div>
                <div
                    className="mt-1.5 flex items-center justify-center gap-1.5 sm:mt-4"
                    role="toolbar"
                    aria-label="Step through the line"
                >
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-11 sm:size-9"
                        onClick={() => jump(0)}
                        disabled={ply === 0}
                        aria-label="Start"
                    >
                        <ChevronFirst />
                    </Button>
                    <Button
                        variant="secondary"
                        size="icon-lg"
                        className="size-11 sm:size-10"
                        onClick={() => jump(ply - 1)}
                        disabled={ply === 0}
                        aria-label="Previous move"
                    >
                        <ChevronLeft />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-lg"
                        className="size-11 sm:size-10"
                        onClick={() => {
                            if (atEnd) {
                                go(0);
                                setPlaying(true);
                            } else setPlaying((p) => !p);
                        }}
                        aria-label={playing ? "Pause narration" : "Play the line"}
                        aria-pressed={playing}
                    >
                        {playing ? <Pause /> : <Play />}
                    </Button>
                    <Button
                        size="icon-lg"
                        className="size-11 sm:size-10"
                        onClick={() => jump(ply + 1)}
                        disabled={atEnd}
                        aria-label="Next move"
                    >
                        <ChevronRight />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-11 sm:size-9"
                        onClick={() => jump(total)}
                        disabled={atEnd}
                        aria-label="End"
                    >
                        <ChevronLast />
                    </Button>
                </div>
                <p className="mt-3 hidden text-center text-xs text-muted-foreground sm:block">
                    Arrow keys step through the line. Space plays or pauses it.
                </p>
            </div>

            <div className="flex flex-col gap-6">
                <section className="min-h-52" aria-live="polite">
                    {step ? (
                        <div key={ply} className="animate-fade-in">
                            {/* On phones the label and the move share one row. */}
                            <div className="flex items-baseline gap-3 sm:block">
                                <p className="text-sm text-muted-foreground sm:text-base">
                                    {mine
                                        ? "Your move"
                                        : `${step.color === "white" ? "White" : "Black"} plays`}
                                </p>
                                <p className="font-display text-3xl leading-none sm:mt-1 sm:text-5xl sm:leading-tight">
                                    <span className="mr-2 text-muted-foreground">
                                        {Math.ceil(step.ply / 2)}.
                                        {step.color === "black" ? ".." : ""}
                                    </span>
                                    <Move
                                        san={step.san}
                                        className={mine ? "text-primary" : undefined}
                                    />
                                </p>
                            </div>
                            <p className="mt-2 max-w-[58ch] font-serif text-lg leading-relaxed text-foreground/90 sm:mt-4 sm:text-xl">
                                {step.comment ?? (
                                    <span className="text-muted-foreground">
                                        The natural reply. Keep going.
                                    </span>
                                )}
                            </p>
                        </div>
                    ) : (
                        <div className="animate-fade-in">
                            <p className="text-muted-foreground">{line.catalogName}</p>
                            <p className="mt-2 max-w-[58ch] font-serif text-xl leading-snug sm:mt-3 sm:text-2xl">
                                {line.intro ??
                                    "Step through the line to see each move and the idea behind it."}
                            </p>
                            <div className="mt-6 flex flex-wrap gap-2">
                                <Button onClick={() => setPlaying(true)}>
                                    <Play aria-hidden /> Play the line
                                </Button>
                                <Button variant="ghost" onClick={() => jump(1)}>
                                    Step through it myself
                                </Button>
                            </div>
                        </div>
                    )}
                </section>

                {atEnd && (
                    <section className="animate-fade-in border-l-2 border-primary pl-5">
                        <h2 className="font-display text-3xl">Plans from here</h2>
                        <p className="mt-2 max-w-[58ch] font-serif text-lg leading-relaxed text-foreground/90">
                            {line.plans}
                        </p>
                        <div className="mt-5 flex flex-wrap gap-2">
                            <Button asChild>
                                <Link href={`/openings/${slug}/${line.id}/drill`}>
                                    Drill it from memory
                                </Link>
                            </Button>
                            <Button variant="ghost" onClick={() => jump(0)}>
                                Watch again
                            </Button>
                        </div>
                    </section>
                )}

                <section className="rounded-lg border border-border p-3">
                    <MoveList steps={line.steps} upTo={ply} side={side} onJump={jump} />
                </section>
            </div>
        </div>
    );
}
