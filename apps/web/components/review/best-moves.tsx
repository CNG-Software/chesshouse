"use client";

// The game viewer's best-moves panel, for the position on the board: our line's move when the
// game is still on it ("Chesshouse plays ♘f3", drawn as the green G arrow by the viewer, with
// the lesson's explanation on the learner's turn, from the opening's static JSON), then
// the top Lichess cloud moves as figurine lines (first LINE_MOVES moves, lib/game-replay.ts
// line) with their evaluations (the first one is the yellow Y arrow when it differs from ours).
// The list keeps the height of three lines whatever it holds, so nothing moves as evaluations
// arrive, and it never shows a spinner: a quiet sentence says what's happening instead.
import { Move } from "@/components/figurine";
import { moveNo, Numbered } from "@/components/review/game-text";
import type { EvalStatus } from "@/components/review/use-evals";
import type { CloudEval } from "@/lib/cloud-eval";
import { line as sanLine } from "@/lib/game-replay";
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
    ours,
    evaluation,
    status,
    ended = null,
}: {
    fen: string;
    ply: number; // 0-based ply of the move to play from here
    // Our line's move here, when still on it; `explanation` is the lesson's comment on it
    // (undefined while the lesson loads, null when there's none or it's the opponent's move).
    ours: { san: string; mine: boolean; explanation: string | null | undefined } | null;
    evaluation: CloudEval | null | undefined;
    status: EvalStatus;
    ended?: string | null; // the game ended on the board here ("Checkmate. …")
}) {
    const lines =
        evaluation?.lines.flatMap((l) => {
            const sans = safeLine(fen, l.ucis.slice(0, LINE_MOVES));
            return sans && sans.length > 0 ? [{ text: evalText(l), sans }] : [];
        }) ?? [];
    const side = ply % 2 === 0 ? "White" : "Black";

    return (
        <section aria-labelledby="best-moves" className="rounded-lg border border-border p-4">
            <h2 id="best-moves" className="text-sm text-muted-foreground">
                Best moves for {side}
            </h2>
            {ours && (
                <p className="mt-2 font-serif text-xl leading-snug">
                    {ours.mine ? "Chesshouse plays " : "The line goes on with "}
                    <Numbered ply={ply} san={ours.san} className="text-primary" />
                </p>
            )}
            {ours?.mine && ours.explanation !== null && (
                // Two lines' room from the start, so the panel holds still as the lesson loads.
                <p
                    aria-busy={ours.explanation === undefined || undefined}
                    className="mt-2 min-h-[3.25em] max-w-[58ch] font-serif text-lg leading-relaxed text-foreground/90"
                >
                    {ours.explanation && (
                        <span key={ours.explanation} className="animate-fade-in">
                            {ours.explanation}
                        </span>
                    )}
                </p>
            )}
            <div className="mt-3 min-h-[5.25rem]">
                {ended ? (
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

function safeLine(fen: string, ucis: string[]): string[] | null {
    try {
        return sanLine(fen, ucis);
    } catch {
        return null;
    }
}
