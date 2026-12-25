"use client";

// The game viewer's evaluation graph, which is also its scrubber: White's winning chance
// (lib/move-verdict.ts winChance) at each position, as a flat area in the board's own square
// colours (White's share light and from the bottom, Black's dark; no gradient), like eval-bar.tsx.
// A position without an evaluation leaves the plain track, and a gap is never drawn across:
// Lichess usually knows only the opening. Under the area, the learner's inaccuracies, mistakes
// and blunders, each its own shape; a thin line through it where the game left our line; and a
// thicker one, with a knob, for the position on the board. Tap or drag anywhere on it to jump; with
// the focus on it, the arrow keys, Page Up and Page Down, Home and End move it.
import { evalWords } from "@/components/games/eval-bar";
import { moveNo } from "@/components/games/game-text";
import type { Slip } from "@/components/games/judgements";
import type { EvalLine } from "@/lib/cloud-eval";
import { winChance } from "@/lib/move-verdict";
import { cn } from "@/lib/utils";

// The slider's keys, in plies: a page is five moves.
const STEPS: Record<string, number> = {
    ArrowRight: 1,
    ArrowUp: 1,
    ArrowLeft: -1,
    ArrowDown: -1,
    PageUp: 10,
    PageDown: -10,
};

export function EvalGraph({
    best,
    pos,
    exit,
    slips,
    onSeek,
}: {
    best: (EvalLine | null)[]; // the best line at each position, from the start; null: unknown
    pos: number;
    exit: number | null; // the position before the move that left our line
    slips: { at: number; kind: Slip }[]; // the learner's, at the position each move led to
    onSeek: (pos: number) => void;
}) {
    const total = best.length - 1;
    if (total <= 0) return null;
    const pct = (p: number) => `${(p / total) * 100}%`;

    function seek(e: React.PointerEvent<HTMLDivElement>) {
        const box = e.currentTarget.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
        onSeek(Math.round(frac * total));
    }

    // Taken here, so the page doesn't scroll. Home and End go on to the viewer's own keys.
    function onKey(e: React.KeyboardEvent) {
        const step = STEPS[e.key];
        if (step === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        onSeek(pos + step);
    }

    const here = best[pos];
    const slip = slips.find((s) => s.at === pos);
    const spoken = [
        pos === 0
            ? "The starting position"
            : `Move ${moveNo(pos - 1)}, ${(pos - 1) % 2 === 0 ? "White" : "Black"}`,
        slip ? `Your ${slip.kind}` : null,
        here ? evalWords(here) : null,
    ].filter(Boolean);

    return (
        <div
            role="slider"
            tabIndex={0}
            aria-label="Move"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={pos}
            aria-valuetext={spoken.join(". ")}
            onKeyDown={onKey}
            onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                seek(e);
            }}
            onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e);
            }}
            className="relative flex h-11 cursor-pointer touch-none flex-col rounded select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background sm:h-14"
        >
            <div className="relative min-h-0 flex-1 overflow-hidden rounded-[3px] bg-secondary">
                <svg
                    aria-hidden
                    viewBox={`0 0 ${total} 1`}
                    preserveAspectRatio="none"
                    className="absolute inset-0 size-full"
                >
                    {runs(best).map((run) => (
                        <Run key={run.from} {...run} total={total} />
                    ))}
                </svg>
                <span className="absolute inset-0 rounded-[3px] ring-1 ring-border ring-inset" />
            </div>
            <div className="relative h-3 shrink-0">
                {slips.map((s) => (
                    <SlipMark
                        key={s.at}
                        kind={s.kind}
                        className="absolute bottom-0 -translate-x-1/2"
                        style={{ left: pct(s.at) }}
                    />
                ))}
            </div>
            {exit !== null && (
                <span
                    data-mark="exit"
                    className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground ring-1 ring-background"
                    style={{ left: pct(exit) }}
                />
            )}
            <span
                data-mark="position"
                className="absolute -top-1 bottom-2 w-[3px] -translate-x-1/2 rounded-full bg-primary ring-1 ring-background"
                style={{ left: pct(pos) }}
            >
                <span className="absolute -top-0.5 left-1/2 size-2 -translate-x-1/2 rounded-full bg-primary ring-1 ring-background" />
            </span>
        </div>
    );
}

// What the marks mean. The slider says the same in words, so it's hidden from screen readers.
export function GraphKey({ exit }: { exit: boolean }) {
    return (
        <p aria-hidden className="flex flex-wrap items-center justify-center gap-x-3">
            <span>Your moves:</span>
            {(["inaccuracy", "mistake", "blunder"] as const).map((kind) => (
                <span key={kind} className="inline-flex items-center gap-1">
                    <SlipMark kind={kind} />
                    {kind}
                </span>
            ))}
            {exit && <ExitKey />}
        </p>
    );
}

export function ExitKey() {
    return (
        <span aria-hidden className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-3 w-0.5 bg-foreground" />
            left the line
        </span>
    );
}

// A small ring, a diamond and a larger triangle: told apart without their colour.
function SlipMark({
    kind,
    className,
    style,
}: {
    kind: Slip;
    className?: string;
    style?: React.CSSProperties;
}) {
    return (
        <svg
            aria-hidden
            data-mark={kind}
            viewBox="0 0 10 10"
            className={cn(
                "size-2.5 shrink-0",
                kind === "inaccuracy" ? "text-muted-foreground" : "text-destructive",
                className,
            )}
            style={style}
        >
            {kind === "inaccuracy" && (
                <circle
                    cx="5"
                    cy="5"
                    r="2.75"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                />
            )}
            {kind === "mistake" && <path d="M5 1 9 5 5 9 1 5Z" fill="currentColor" />}
            {kind === "blunder" && <path d="M5 0 10 9.5H0Z" fill="currentColor" />}
        </svg>
    );
}

// Neighbouring positions that all have an evaluation.
type KnownRun = { from: number; chances: number[] };

function runs(best: (EvalLine | null)[]): KnownRun[] {
    const out: KnownRun[] = [];
    let run: KnownRun | null = null;
    best.forEach((l, p) => {
        if (!l) {
            run = null;
            return;
        }
        if (!run) out.push((run = { from: p, chances: [] }));
        run.chances.push(winChance(l, "white"));
    });
    return out;
}

// One run: each position owns half a move either side of it, so a lone one still shows, and
// nothing reaches into the unknown.
function Run({ from, chances, total }: KnownRun & { total: number }) {
    const to = from + chances.length - 1;
    const x0 = Math.max(0, from - 0.5);
    const x1 = Math.min(total, to + 0.5);
    const y = (chance: number) => 1 - chance;
    const points = [
        `${x0},1`,
        `${x0},${y(chances[0]!)}`,
        ...chances.map((c, k) => `${from + k},${y(c)}`),
        `${x1},${y(chances[chances.length - 1]!)}`,
        `${x1},1`,
    ];
    return (
        <g data-run={`${from}-${to}`}>
            <rect x={x0} y={0} width={x1 - x0} height={1} className="fill-square-dark" />
            <polygon points={points.join(" ")} className="fill-square-light" />
            {/* The even line. */}
            <line
                x1={x0}
                x2={x1}
                y1={0.5}
                y2={0.5}
                stroke="var(--board-ink)"
                vectorEffect="non-scaling-stroke"
            />
        </g>
    );
}
