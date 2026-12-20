// The chessboard on the share cards (lib/og-card.tsx), drawn by next/og (Satori): flex squares
// in the Walnut colours, the Classic pieces as data-URI images, and an SVG overlay for the
// lesson arrow. Server only (it reads the piece files with fs). It parses the FEN's piece
// placement itself, like components/board/mini-board.tsx: no chess rules are needed here.
import { readFileSync } from "node:fs";
import path from "node:path";

// The Walnut board's colours ([data-board="walnut"] in app/globals.css) and the lesson arrow's
// green (G in components/board/board.tsx), as sRGB: Satori doesn't read oklch.
const SQUARE_LIGHT = "#eaddc1"; // oklch(0.9 0.04 86)
const SQUARE_DARK = "#936644"; // oklch(0.55 0.075 58)
const FRAME = "#3b2618"; // oklch(0.29 0.04 52)
const FRAME_EDGE = "#72552b"; // oklch(0.47 0.07 75)
const SHADOW = "rgba(4, 3, 2, 0.7)"; // the dark mode's --shadow-tint
const ARROW = "rgba(67, 185, 102, 0.88)"; // oklch(0.7 0.16 150 / 88%)

const FILES = "abcdefgh";
const PIECE_KEYS = ["K", "Q", "R", "B", "N", "P"].flatMap((p) => [`w${p}`, `b${p}`]);

// Paths are relative to apps/web, where `next build` runs. Each stays statically scoped to its
// folder: a fully dynamic path.join(process.cwd(), ...) makes Turbopack trace (and deploy) the
// whole project. Scripts that render cards must run from apps/web.
function readPiece(key: string): string {
    return readFileSync(path.join(process.cwd(), "public/pieces/classic", `${key}.svg`), "utf8");
}

const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

// The Classic set (BSD-3, public/pieces/classic/LICENSE), read once at module load.
const PIECES: Record<string, string> = Object.fromEntries(
    PIECE_KEYS.map((key) => [key, dataUri(readPiece(key))]),
);

// A figurine for move text, as components/figurine.tsx draws it: the white piece as a solid
// silhouette in one colour. Every fill and stroke becomes that colour, so the inner detail
// lines vanish into the shape, and a thinner stroke (1 of 45) keeps the king's cross legible.
const figurineCache = new Map<string, string>();
export function figurineSrc(piece: string, color: string): string {
    const id = `${piece}${color}`;
    let src = figurineCache.get(id);
    if (!src) {
        const svg = readPiece(`w${piece}`)
            .replace(/#ffffff|#000000/g, color)
            .replace(/stroke-width:1\.5/g, "stroke-width:1");
        src = dataUri(svg);
        figurineCache.set(id, src);
    }
    return src;
}

type Square = { x: number; y: number };

function place(file: number, rank: number, orientation: "white" | "black"): Square {
    // file 0..7 = a..h, rank 0..7 = the FEN's row (0 = rank 8)
    return orientation === "white" ? { x: file, y: rank } : { x: 7 - file, y: 7 - rank };
}

function squareAt(sq: string, orientation: "white" | "black"): Square {
    return place(FILES.indexOf(sq[0]!), 8 - Number(sq[1]), orientation);
}

export function OgBoard({
    fen,
    orientation,
    arrow,
    size,
}: {
    fen: string;
    orientation: "white" | "black";
    arrow?: { from: string; to: string };
    // The squares' width; the frame adds 12px on each side.
    size: number;
}) {
    const cell = size / 8;
    const grid: (string | null)[][] = Array.from({ length: 8 }, () => Array(8).fill(null));
    (fen.split(" ")[0] ?? "").split("/").forEach((row, r) => {
        let f = 0;
        for (const ch of row) {
            if (/\d/.test(ch)) f += Number(ch);
            else {
                const { x, y } = place(f, r, orientation);
                grid[y]![x] = `${ch === ch.toUpperCase() ? "w" : "b"}${ch.toUpperCase()}`;
                f++;
            }
        }
    });

    return (
        // The frame: a 1px edge around an 11px walnut band, as --shadow-board draws it on the
        // site. The board casts the card's only shadow.
        <div
            style={{
                display: "flex",
                padding: 1,
                borderRadius: 5,
                backgroundColor: FRAME_EDGE,
                boxShadow: `0 30px 60px -20px ${SHADOW}`,
            }}
        >
            <div
                style={{
                    display: "flex",
                    padding: 11,
                    borderRadius: 4,
                    backgroundColor: FRAME,
                }}
            >
                <div
                    style={{
                        display: "flex",
                        flexDirection: "column",
                        position: "relative",
                        width: size,
                        height: size,
                    }}
                >
                    {grid.map((row, y) => (
                        <div key={y} style={{ display: "flex" }}>
                            {row.map((piece, x) => (
                                <div
                                    key={x}
                                    style={{
                                        display: "flex",
                                        width: cell,
                                        height: cell,
                                        backgroundColor:
                                            (x + y) % 2 === 0 ? SQUARE_LIGHT : SQUARE_DARK,
                                    }}
                                >
                                    {piece && (
                                        <img
                                            src={PIECES[piece]}
                                            width={cell}
                                            height={cell}
                                            alt=""
                                        />
                                    )}
                                </div>
                            ))}
                        </div>
                    ))}
                    {arrow && <Arrow {...arrow} orientation={orientation} size={size} />}
                </div>
            </div>
        </div>
    );
}

// A lesson arrow from the centre of one square to near the centre of the other, in board
// units (one square = 1).
function Arrow({
    from,
    to,
    orientation,
    size,
}: {
    from: string;
    to: string;
    orientation: "white" | "black";
    size: number;
}) {
    const a = squareAt(from, orientation);
    const b = squareAt(to, orientation);
    const x1 = a.x + 0.5;
    const y1 = a.y + 0.5;
    const x2 = b.x + 0.5;
    const y2 = b.y + 0.5;
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len === 0) return null;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const head = 0.42; // head length
    const half = 0.27; // head half-width
    const tipX = x2 - ux * 0.12;
    const tipY = y2 - uy * 0.12;
    const baseX = tipX - ux * head;
    const baseY = tipY - uy * head;
    // One outline (shaft and head together), so the translucent green has no overlap seam.
    const shaft = 0.085; // half the shaft's width
    const points = [
        [x1 - uy * shaft, y1 + ux * shaft],
        [baseX - uy * shaft, baseY + ux * shaft],
        [baseX - uy * half, baseY + ux * half],
        [tipX, tipY],
        [baseX + uy * half, baseY - ux * half],
        [baseX + uy * shaft, baseY - ux * shaft],
        [x1 + uy * shaft, y1 - ux * shaft],
    ]
        .map((p) => p.map((n) => n.toFixed(3)).join(","))
        .join(" ");

    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 8 8"
            style={{ position: "absolute", left: 0, top: 0 }}
        >
            <polygon points={points} fill={ARROW} />
        </svg>
    );
}
