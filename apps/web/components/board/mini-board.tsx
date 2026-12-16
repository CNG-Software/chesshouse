// A small static board for lists and illustrations, rendered on the server with no hooks: SVG
// squares in the chosen board's colours, the chosen piece set as HTML elements (an SVG <image>
// can't read the --piece-* CSS variables), and an SVG overlay for the hint dots and arrow.
// Not interactive.
import { cn } from "@/lib/utils";

const FILES = "abcdefgh";

export function MiniBoard({
    fen,
    orientation = "white",
    arrow,
    dots = [],
    className,
    label,
}: {
    fen: string;
    orientation?: "white" | "black";
    arrow?: { from: string; to: string };
    dots?: string[];
    className?: string;
    label: string;
}) {
    const rows = (fen.split(" ")[0] ?? "").split("/");
    const pieces: { x: number; y: number; key: string }[] = [];
    rows.forEach((row, r) => {
        let f = 0;
        for (const ch of row) {
            if (/\d/.test(ch)) f += Number(ch);
            else {
                const color = ch === ch.toUpperCase() ? "w" : "b";
                pieces.push({ ...place(f, r, orientation), key: `${color}${ch.toUpperCase()}` });
                f++;
            }
        }
    });
    const at = (sq: string) => {
        const p = place(FILES.indexOf(sq[0]!), 8 - Number(sq[1]), orientation);
        return { cx: p.x + 0.5, cy: p.y + 0.5 };
    };

    return (
        <div
            role="img"
            aria-label={label}
            className={cn("relative block aspect-square overflow-hidden rounded-[3px]", className)}
        >
            <svg viewBox="0 0 8 8" aria-hidden className="absolute inset-0 size-full">
                {Array.from({ length: 64 }, (_, i) => {
                    const x = i % 8;
                    const y = Math.floor(i / 8);
                    return (
                        <rect
                            key={i}
                            x={x}
                            y={y}
                            width={1}
                            height={1}
                            style={{
                                fill:
                                    (x + y) % 2 === 0
                                        ? "var(--square-light)"
                                        : "var(--square-dark)",
                            }}
                        />
                    );
                })}
            </svg>
            {pieces.map((p, i) => (
                <span
                    key={i}
                    aria-hidden
                    className="absolute size-[12.5%] bg-contain bg-center bg-no-repeat"
                    style={{
                        left: `${p.x * 12.5}%`,
                        top: `${p.y * 12.5}%`,
                        backgroundImage: `var(--piece-${p.key})`,
                    }}
                />
            ))}
            {(dots.length > 0 || arrow) && (
                <svg viewBox="0 0 8 8" aria-hidden className="absolute inset-0 size-full">
                    {dots.map((sq) => {
                        const c = at(sq);
                        return (
                            <circle key={sq} {...c} r={0.14} style={{ fill: "var(--board-ink)" }} />
                        );
                    })}
                    {arrow && <ArrowLine from={at(arrow.from)} to={at(arrow.to)} />}
                </svg>
            )}
        </div>
    );
}

function ArrowLine({
    from,
    to,
}: {
    from: { cx: number; cy: number };
    to: { cx: number; cy: number };
}) {
    const dx = to.cx - from.cx;
    const dy = to.cy - from.cy;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const end = { x: to.cx - ux * 0.3, y: to.cy - uy * 0.3 };
    const head = 0.32;
    const px = -uy * head * 0.6;
    const py = ux * head * 0.6;
    return (
        <g
            style={{ fill: "var(--board-highlight)", stroke: "var(--board-highlight)" }}
            opacity={0.9}
        >
            <line x1={from.cx} y1={from.cy} x2={end.x} y2={end.y} strokeWidth={0.16} />
            <polygon
                points={`${to.cx - ux * 0.05},${to.cy - uy * 0.05} ${end.x + px},${end.y + py} ${end.x - px},${end.y - py}`}
                stroke="none"
            />
        </g>
    );
}

function place(file: number, rankFromTop: number, orientation: "white" | "black") {
    return orientation === "white"
        ? { x: file, y: rankFromTop }
        : { x: 7 - file, y: 7 - rankFromTop };
}
