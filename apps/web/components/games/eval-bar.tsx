"use client";

// The game viewer's evaluation bar: White's winning chance (lib/move-verdict.ts winChance) from
// the best line of a Lichess cloud evaluation, as a flat bar in the board's own square colours
// (White's share light, Black's dark; no gradient). Vertical beside the board from sm, with White
// on the side White plays from; a slim horizontal bar under the board on phones. With no
// evaluation its track stays, empty and neutral, so nothing moves as evaluations arrive.
// Screen readers get a meter with the evaluation in words, and nothing while it's empty.
// The fill's transition is off with reduced motion.
import type { EvalLine } from "@/lib/cloud-eval";
import { evalText, winChance } from "@/lib/move-verdict";
import { cn } from "@/lib/utils";

const EMPTY = "bg-secondary ring-1 ring-inset ring-border";

export function EvalBar({
    best,
    orientation,
    layout,
    className,
}: {
    best: EvalLine | null; // the evaluation's best line; null leaves the track empty
    orientation: "white" | "black"; // the board's: White's share starts from White's side
    layout: "vertical" | "horizontal";
    className?: string;
}) {
    const chance = best ? winChance(best, "white") : 0.5;
    const pct = `${Math.round(chance * 1000) / 10}%`;
    const label = best ? evalText(best) : "";
    const meter = best
        ? {
              role: "meter",
              "aria-label": "Evaluation",
              "aria-valuemin": 0,
              "aria-valuemax": 100,
              "aria-valuenow": Math.round(chance * 100),
              "aria-valuetext": evalWords(best),
          }
        : { "aria-hidden": true };
    // White's share grows from White's side of the board: the bottom (or left) when White is
    // at the bottom.
    const whiteFirst = orientation === "white";

    if (layout === "horizontal") {
        return (
            <div {...meter} className={cn("flex items-center gap-2", className)}>
                <div
                    className={cn(
                        "relative h-1.5 flex-1 overflow-hidden rounded-full",
                        best ? "bg-square-dark" : EMPTY,
                        !whiteFirst && "rotate-180",
                    )}
                >
                    {best && (
                        <span
                            className="absolute inset-y-0 left-0 bg-square-light transition-[width] duration-500 motion-reduce:transition-none"
                            style={{ width: pct }}
                        />
                    )}
                </div>
                <span
                    aria-hidden
                    className="w-9 text-right text-xs text-muted-foreground tabular-nums"
                >
                    {label}
                </span>
            </div>
        );
    }
    return (
        <div {...meter} className={cn("flex w-8 flex-col items-center gap-1.5", className)}>
            <div
                className={cn(
                    "relative w-3 flex-1 overflow-hidden rounded-full",
                    best ? "bg-square-dark ring-1 ring-inset ring-border" : EMPTY,
                    !whiteFirst && "rotate-180",
                )}
            >
                {best && (
                    <span
                        className="absolute inset-x-0 bottom-0 bg-square-light transition-[height] duration-500 motion-reduce:transition-none"
                        style={{ height: pct }}
                    />
                )}
            </div>
            <span
                aria-hidden
                className="h-3 text-[11px] leading-3 text-muted-foreground tabular-nums"
            >
                {label}
            </span>
        </div>
    );
}

// "White is better, +0.8", "About equal, +0.2", "Black mates in 2".
export function evalWords(line: EvalLine): string {
    if (line.mate !== undefined) {
        const n = Math.abs(line.mate);
        if (line.mate === 0) return "Checkmate";
        return `${line.mate > 0 ? "White" : "Black"} mates in ${n}`;
    }
    const cp = line.cp ?? 0;
    const text = evalText(line);
    if (Math.abs(cp) < 50) return `About equal, ${text}`;
    return `${cp > 0 ? "White" : "Black"} is better, ${text}`;
}
