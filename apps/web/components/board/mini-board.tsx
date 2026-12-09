"use client";

// A small static board for lists and illustrations: plain SVG, the board's own piece set, and
// the theme's square colours. Optional arrow and hint dots. Not interactive.
import { defaultPieces } from "react-chessboard";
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
        <svg
            viewBox="0 0 8 8"
            role="img"
            aria-label={label}
            className={cn("block aspect-square rounded-[3px]", className)}
        >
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
                            fill: (x + y) % 2 === 0 ? "var(--square-light)" : "var(--square-dark)",
                        }}
                    />
                );
            })}
            {pieces.map((p, i) => (
                <svg key={i} x={p.x} y={p.y} width={1} height={1} viewBox="0 0 45 45">
                    {defaultPieces[p.key]?.()}
                </svg>
            ))}
            {dots.map((sq) => {
                const c = at(sq);
                return <circle key={sq} {...c} r={0.14} style={{ fill: "var(--board-ink)" }} />;
            })}
            {arrow && <ArrowLine from={at(arrow.from)} to={at(arrow.to)} />}
        </svg>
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
        <g style={{ fill: "var(--primary)", stroke: "var(--primary)" }} opacity={0.9}>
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
