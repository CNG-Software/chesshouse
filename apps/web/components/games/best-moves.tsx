"use client";

// The game viewer's best-moves panel, for the position on the board: our line's move when the
// game is still on it ("Chesshouse plays ♘f3", drawn as the green G arrow by the viewer), then
// the top Lichess cloud moves as figurine lines (first LINE_MOVES moves, lib/game-replay.ts
// line) with their evaluations (the first one is the yellow Y arrow when it differs from ours),
// and last, on the learner's turn, why our move is played (the lesson's explanation, from the
// opening's static JSON). Our move's row and the three lines keep their height whatever they
// hold; only the explanation, at the end, grows. It never shows a spinner: a quiet sentence says
// what's happening instead. After "Next mistake" everything here waits for "Show the best move".
import { useRef } from "react";
import { Move } from "@/components/figurine";
import { moveNo, Numbered } from "@/components/games/game-text";
import { safeLine } from "@/components/games/judgements";
import type { EvalStatus } from "@/components/games/use-evals";
import { Button } from "@/components/ui/button";
import type { CloudEval } from "@/lib/cloud-eval";
import { evalText } from "@/lib/move-verdict";
import { cn } from "@/lib/utils";

const LINE_MOVES = 6;

const STATUS_TEXT: Record<Exclude<EvalStatus, "ready">, string> = {
    loading: "Looking up this position…",
    none: "No evaluation for this position yet.",
    paused: "Evaluations paused for a minute.",
    offline: "You're offline, so there are no evaluations.",
    failed: "Couldn't get an evaluation for this position.",
};

export function BestMoves({
    fen,
    ply,
    matched,
    ours,
    evaluation,
    status,
    ended = null,
    hidden,
    onShow,
    className,
}: {
    fen: string;
    ply: number; // 0-based ply of the move to play from here
    matched: boolean; // the game followed one of our lines, so our move has a row
    // Our line's move here, when still on it; `explanation` is the lesson's comment on it
    // (undefined while the lesson loads, null when there's none or it's the opponent's move).
    ours: { san: string; mine: boolean; explanation: string | null | undefined } | null;
    evaluation: CloudEval | null | undefined;
    status: EvalStatus;
    ended?: string | null; // the game ended on the board here ("Checkmate. …")
    hidden: boolean; // the learner is thinking: show the button instead of any move
    onShow: () => void;
    className?: string;
}) {
    const panel = useRef<HTMLElement>(null);
    const lines = hidden
        ? []
        : (evaluation?.lines.flatMap((l) => {
              const sans = safeLine(fen, l.ucis.slice(0, LINE_MOVES));
              return sans && sans.length > 0 ? [{ text: evalText(l), sans }] : [];
          }) ?? []);
    const side = ply % 2 === 0 ? "White" : "Black";

    return (
        <section
            ref={panel}
            tabIndex={-1}
            aria-labelledby="best-moves"
            className={cn("rounded-lg border border-border p-4 outline-none", className)}
        >
            <h2 id="best-moves" className="text-sm text-muted-foreground">
                Best moves for {side}
            </h2>
            {matched && (
                <p className="mt-2 min-h-7 font-serif text-xl leading-7">
                    {hidden ? null : ours ? (
                        <>
                            {ours.mine ? "Chesshouse plays " : "The line goes on with "}
                            <Numbered ply={ply} san={ours.san} className="text-primary" />
                        </>
                    ) : (
                        <span className="text-base text-faint-foreground">
                            Our line doesn&apos;t cover this position.
                        </span>
                    )}
                </p>
            )}
            <div className="mt-3 min-h-[5.5rem]">
                {hidden ? (
                    <Button
                        variant="secondary"
                        className="max-sm:h-11"
                        onClick={() => {
                            onShow();
                            // The button goes away: keep the keyboard and screen reader here.
                            panel.current?.focus({ preventScroll: true });
                        }}
                    >
                        Show the best move
                    </Button>
                ) : ended ? (
                    <p className="text-sm text-muted-foreground">{ended}</p>
                ) : status === "ready" && lines.length > 0 ? (
                    <ol aria-label="Lichess's top moves" className="grid gap-0.5">
                        {lines.map((l, i) => (
                            <li key={i} className="flex min-h-7 items-baseline gap-3">
                                <span className="w-11 shrink-0 text-sm text-muted-foreground tabular-nums">
                                    {l.text}
                                </span>
                                <span
                                    className={cn(
                                        "min-w-0 truncate font-serif text-base",
                                        i === 0 ? "text-foreground" : "text-muted-foreground",
                                    )}
                                >
                                    <FromPly ply={ply} sans={l.sans} />
                                </span>
                            </li>
                        ))}
                    </ol>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        {STATUS_TEXT[status === "ready" ? "none" : status]}
                    </p>
                )}
            </div>
            <p className="mt-2 text-xs text-faint-foreground">Evaluations from the Lichess cloud</p>
            {!hidden && ours?.mine && ours.explanation && (
                <p
                    key={ours.explanation}
                    className="mt-4 max-w-[60ch] animate-fade-in border-t border-border pt-3 font-serif text-lg leading-[1.6]"
                >
                    <span className="text-muted-foreground">
                        Why <Numbered ply={ply} san={ours.san} />?
                    </span>{" "}
                    {ours.explanation}
                </p>
            )}
        </section>
    );
}

// "9...♘f6 10.♗e2 ♗e7": a line numbered from `ply` (0-based).
function FromPly({ ply, sans }: { ply: number; sans: string[] }) {
    return (
        <>
            {sans.map((san, k) => {
                const p = ply + k;
                const no = p % 2 === 0 ? `${moveNo(p)}.` : k === 0 ? `${moveNo(p)}...` : "";
                return (
                    <span key={k}>
                        {k > 0 && " "}
                        {no}
                        <Move san={san} />
                    </span>
                );
            })}
        </>
    );
}
