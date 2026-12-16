// Progress through a line as one tick per move: filled once played, the learner's own moves
// in the accent, the opponent's in faint ink, upcoming ones a surface step. Reads at a glance
// where a "5 / 19" counter has to be parsed.
import type { Side, Step } from "@chesshouse/openings";
import { cn } from "@/lib/utils";

export function PlyTicks({ steps, upTo, side }: { steps: Step[]; upTo: number; side: Side }) {
    return (
        <div
            className="flex flex-1 items-center gap-[3px]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={upTo}
            aria-label={`Move ${upTo} of ${steps.length}`}
        >
            {steps.map((s) => (
                <span
                    key={s.ply}
                    className={cn(
                        "h-2 flex-1 rounded-[2px] transition-colors duration-300",
                        s.ply > upTo
                            ? "bg-secondary ring-1 ring-inset ring-border"
                            : s.color === side
                              ? "bg-primary"
                              : "bg-faint-foreground",
                    )}
                />
            ))}
        </div>
    );
}
