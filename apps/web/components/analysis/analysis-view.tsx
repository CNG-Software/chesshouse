"use client";

// The Analysis page: a free board that starts from the usual position, a diagram or one set up by
// hand. Both sides move on it (lib/analysis.ts holds the line and the place in it), and the text
// beside it names the opening, the named moves from here and our lessons that pass through.
// Reading a picture and setting up a position are setup-flow.tsx, loaded when it's asked for and
// shown instead of the board; the board comes back as it was on "Cancel".
// The position lasts while the browser tab is open (lib/analysis-session.ts). The catalog (~3,900
// positions) loads after the page is on screen, so the board is instant. There is no engine.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { START_FEN, uciSquares } from "@chesshouse/shared/chess";
import { AnalysisText, type Catalog, type CourseHit } from "@/components/analysis/analysis-text";
import { OpeningSearch } from "@/components/analysis/opening-search";
import { ScanButton, useDroppedPicture } from "@/components/analysis/scan-button";
import type { SetupStart } from "@/components/analysis/setup-flow";
import { SetupLoader } from "@/components/analysis/setup-loader";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { SoftButton } from "@/components/games/soft-button";
import { Button } from "@/components/ui/button";
import { analysisOf, fenAt, freshAnalysis, playMove, stepTo, type Analysis } from "@/lib/analysis";
import { readSession, saveSession } from "@/lib/analysis-session";

// From lg the board is as wide as the screen's height allows, so that it and its buttons fit on
// one screen: 18rem is the site's header, the title and the buttons. Below lg, lesson-board does
// the same. The entry buttons sit under the board, and beside it from lg.
const LAYOUT =
    "mt-3 grid gap-x-14 sm:mt-6 lg:grid-cols-[min(34rem,max(22rem,calc(100svh_-_18rem)))_minmax(0,1fr)] lg:grid-rows-[auto_1fr]";

export function AnalysisView({ course }: { course: Record<string, CourseHit[]> }) {
    const [analysis, setAnalysis] = useState<Analysis>(() => freshAnalysis());
    const [orientation, setOrientation] = useState<"white" | "black">("white");
    const [cat, setCat] = useState<Catalog | null>(null);
    // The picture being read or the position being set up; `id` starts the flow again for another.
    const [setup, setSetup] = useState<{ id: number; start: SetupStart } | null>(null);
    const board = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let live = true;
        import("@chesshouse/openings/catalog").then(
            (m) => live && setCat(m),
            () => {}, // offline before it was ever saved: the board works without names
        );
        return () => {
            live = false;
        };
    }, []);

    // The saved position is known only in the browser, so it's read after mount, then kept.
    const [restored, setRestored] = useState(false);
    useEffect(() => {
        const saved = readSession();
        if (saved) {
            setAnalysis(saved.analysis);
            setOrientation(saved.orientation);
        }
        setRestored(true);
    }, []);
    useEffect(() => {
        if (restored) saveSession({ analysis, orientation });
    }, [restored, analysis, orientation]);

    const open = useCallback((start: SetupStart) => {
        setSetup((s) => ({ id: (s?.id ?? 0) + 1, start }));
    }, []);
    const onPicture = useCallback((file: File) => open({ kind: "picture", file }), [open]);
    const dropping = useDroppedPicture(onPicture);

    // The flow took the board's place and the focus with it: give both back.
    const inSetup = setup !== null;
    const wasInSetup = useRef(false);
    useEffect(() => {
        if (wasInSetup.current && !inSetup) {
            board.current?.focus({ preventScroll: true });
            window.scrollTo(0, 0);
        }
        wasInSetup.current = inSetup;
    }, [inSetup]);

    useEffect(() => {
        if (inSetup) return;
        function onKey(e: KeyboardEvent) {
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
            const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!step || ownsArrows(e.target)) return;
            setAnalysis((a) => stepTo(a, a.at + step));
            e.preventDefault();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [inSetup]);

    const { start, moves, at } = analysis;
    const fen = fenAt(analysis);
    const last = at > 0 ? moves[at - 1]! : null;
    const lastMove = useMemo(() => (last ? uciSquares(last.uci) : null), [last]);
    const go = (to: number) => setAnalysis(stepTo(analysis, to));

    function play(from: string, to: string, promotion?: "q" | "r" | "b" | "n"): boolean {
        const next = playMove(analysis, { from, to, promotion });
        if (next) setAnalysis(next);
        return next !== null;
    }

    function showOpening(sans: string[]) {
        setAnalysis(analysisOf(sans));
        // Below lg the search is far under the board it changes.
        if ((board.current?.getBoundingClientRect().top ?? 0) < 0) window.scrollTo(0, 0);
    }

    return (
        <>
            {setup ? (
                <SetupLoader
                    key={setup.id}
                    start={setup.start}
                    onUse={(from, side) => {
                        setAnalysis(freshAnalysis(from));
                        setOrientation(side);
                        setSetup(null);
                    }}
                    onCancel={() => setSetup(null)}
                />
            ) : (
                <div className={LAYOUT}>
                    <div
                        ref={board}
                        tabIndex={-1}
                        role="group"
                        aria-label="Analysis board"
                        className="min-w-0 outline-none lg:row-span-2"
                    >
                        <div className="lesson-board">
                            <BoardFrame>
                                <LazyBoard
                                    fen={fen}
                                    orientation={orientation}
                                    interactive
                                    anySide
                                    lastMove={lastMove}
                                    onMove={play}
                                />
                            </BoardFrame>
                        </div>
                        <div
                            role="toolbar"
                            aria-label="Board controls"
                            className="mt-4 flex items-center justify-center gap-1 sm:mt-5 sm:gap-1.5"
                        >
                            <SoftButton
                                variant="secondary"
                                size="icon-lg"
                                className="size-11 sm:size-10"
                                onClick={() => go(at - 1)}
                                off={at === 0}
                                aria-label="Previous move"
                            >
                                <ChevronLeft />
                            </SoftButton>
                            <SoftButton
                                size="icon-lg"
                                className="size-11 sm:size-10"
                                onClick={() => go(at + 1)}
                                off={at === moves.length}
                                aria-label="Next move"
                            >
                                <ChevronRight />
                            </SoftButton>
                            <Button
                                type="button"
                                variant="ghost"
                                className="h-11 px-3 sm:h-10"
                                onClick={() =>
                                    setOrientation((o) => (o === "white" ? "black" : "white"))
                                }
                            >
                                Flip board
                            </Button>
                            <SoftButton
                                variant="ghost"
                                className="h-11 px-3 sm:h-10"
                                onClick={() => setAnalysis(freshAnalysis())}
                                off={start === START_FEN && moves.length === 0}
                            >
                                Start over
                            </SoftButton>
                        </div>
                    </div>

                    {/* ScanButton brings its button and, on a row of its own, the line about
                        the picture. */}
                    <div className="mt-2 flex flex-wrap justify-center gap-2 lg:mt-0 lg:justify-start">
                        <ScanButton onPicture={onPicture} />
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11 flex-1 sm:h-9 sm:flex-none"
                            onClick={() => open({ kind: "setup", fen, orientation })}
                        >
                            Set up a position
                        </Button>
                    </div>

                    <div className="mt-6 flex min-w-0 flex-col gap-8 sm:mt-8 sm:gap-10">
                        <AnalysisText
                            analysis={analysis}
                            cat={cat}
                            lessonsAt={course}
                            onStep={go}
                            onPlay={(uci) =>
                                play(
                                    uci.slice(0, 2),
                                    uci.slice(2, 4),
                                    (uci[4] || undefined) as "q" | undefined,
                                )
                            }
                        />
                        <OpeningSearch cat={cat} onChoose={showOpening} />
                    </div>
                </div>
            )}
            {dropping && (
                <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-overlay p-4">
                    <p className="rounded-lg border-2 border-dashed border-primary bg-card px-8 py-10 text-center font-display text-3xl">
                        Drop the picture to read it
                    </p>
                </div>
            )}
        </>
    );
}

// Arrow keys that belong to something else: a field, a dialog, or a piece the keyboard is on
// (Space picks it up and the arrows carry it). A piece focused by a click doesn't count.
function ownsArrows(t: EventTarget | null): boolean {
    if (!(t instanceof HTMLElement)) return false;
    if (t.isContentEditable || t.closest("input, textarea, select")) return true;
    if (t.closest('[role="dialog"], [role="alertdialog"], [role="menu"], dialog')) return true;
    return t.closest("[data-board-frame]") !== null && t.matches(":focus-visible");
}
