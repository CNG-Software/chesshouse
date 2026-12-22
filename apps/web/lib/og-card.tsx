// Share cards (Open Graph and Twitter images), drawn at build time with next/og in the site's
// default look: Dark mode, the Walnut board, the Classic pieces. Server only: it imports
// lessons. The routes in app/**/opengraph-image.tsx call these.
//
// The card size, content type and alt text live in lib/share.ts, which has no lesson data or
// file reads, so pages can import them without loading this module.
//
// Fonts: Newsreader 500 and Inter 400/500, latin-subset WOFF files in assets/og/ (SIL OFL 1.1,
// assets/og/OFL.txt). Satori reads TTF, OTF and WOFF, not WOFF2, and not oklch colours.
import { readFileSync } from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { Line, Opening } from "@chesshouse/openings";
import { getOpening } from "@chesshouse/openings";
import { BRASS, CHARCOAL } from "@/lib/app-icon";
import { KING_PATHS } from "@/lib/king-paths";
import { figurineSrc, OgBoard } from "@/lib/og-board";
import { summarize } from "@/lib/summaries";
import { OG_SIZE } from "@/lib/share";

// The dark mode's --foreground and --muted-foreground (app/globals.css) as sRGB.
const FOREGROUND = "#ece7df"; // oklch(0.93 0.012 80)
const MUTED = "#ada79e"; // oklch(0.73 0.015 75)

const BOARD = 480; // the squares; the frame adds 12px a side
const PAD = 60;

function font(file: string): ArrayBuffer {
    return new Uint8Array(readFileSync(path.join(process.cwd(), "assets/og", file))).buffer;
}

const FONTS = [
    { name: "Newsreader", data: font("Newsreader-Medium.woff"), weight: 500 as const },
    { name: "Inter", data: font("Inter-Regular.woff"), weight: 400 as const },
    { name: "Inter", data: font("Inter-Medium.woff"), weight: 500 as const },
];

// The landing page and every page without its own card.
export function siteCard(): ImageResponse {
    const italian = getOpening("italian-game");
    const key = italian && summarize(italian).key;
    return card(
        <Text>
            <Wordmark size={40} />
            <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
                {/* Broken by hand: Satori has no text-wrap: balance, and its own break leaves
                    "reason." alone on the last line. */}
                <Title size={76} style={{ flexDirection: "column" }}>
                    <span>Every opening</span>
                    <span>move has</span>
                    <span>a reason.</span>
                </Title>
                <div
                    style={{
                        display: "flex",
                        marginTop: 28,
                        fontFamily: "Inter",
                        fontSize: 30,
                        lineHeight: 1.4,
                        flexDirection: "column",
                        color: MUTED,
                    }}
                >
                    <span>Learn modern chess openings</span>
                    <span>one move at a time.</span>
                </div>
            </div>
        </Text>,
        key && <OgBoard fen={key.fen} orientation="white" arrow={key.arrow} size={BOARD} />,
    );
}

// /openings/<slug>
export function openingCard(opening: Opening): ImageResponse {
    const { key, lines } = summarize(opening);
    const main = lines.filter((l) => l.kind !== "sideline").length;
    const side = lines.length - main;
    const role =
        opening.side === "white"
            ? "An opening for White"
            : opening.against === "e4"
              ? "An answer to 1.e4"
              : opening.against === "d4"
                ? "An answer to 1.d4"
                : "An opening for Black";
    const counts =
        `${plural(main, "line")}${side > 0 ? ` and ${plural(side, "sideline")}` : ""}` +
        `, ${opening.level}`;

    return card(
        <Text>
            <Wordmark size={30} />
            <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
                <Meta>{role}</Meta>
                <Title size={titleSize(opening.name)} style={{ marginTop: 14 }}>
                    {opening.name}
                </Title>
                <Moves sans={key.sans} style={{ marginTop: 26 }} />
            </div>
            <Meta style={{ marginTop: "auto" }}>{counts}</Meta>
        </Text>,
        <OgBoard fen={key.fen} orientation={opening.side} arrow={key.arrow} size={BOARD} />,
    );
}

// /openings/<slug>/<line>/learn and /drill
export function lineCard(opening: Opening, line: Line): ImageResponse {
    const last = line.steps[line.steps.length - 1]!;
    const learnerMoves = line.steps.filter((s) => s.color === opening.side).length;
    const branch = line.kind === "sideline" ? line.steps[line.branchPly - 1] : undefined;

    return card(
        <Text>
            <Wordmark size={30} />
            <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
                <Meta>{opening.name}</Meta>
                <Title size={titleSize(line.name)} style={{ marginTop: 14 }}>
                    {line.name}
                </Title>
            </div>
            {branch ? (
                <Meta style={{ marginTop: "auto", alignItems: "center" }}>
                    <span style={{ marginRight: 10 }}>Leaves the book at</span>
                    <MoveText
                        san={branch.san}
                        prefix={`${Math.ceil(branch.ply / 2)}${branch.color === "white" ? "." : "..."}`}
                        color={FOREGROUND}
                        size={28}
                    />
                </Meta>
            ) : (
                <Meta style={{ marginTop: "auto" }}>{plural(learnerMoves, "move")}</Meta>
            )}
        </Text>,
        <OgBoard
            fen={last.fenAfter}
            orientation={opening.side}
            arrow={{ from: last.uci.slice(0, 2), to: last.uci.slice(2, 4) }}
            size={BOARD}
        />,
    );
}

function plural(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// Long names step down in size and wrap; they're never cut.
function titleSize(text: string): number {
    if (text.length <= 16) return 76;
    if (text.length <= 24) return 68;
    if (text.length <= 32) return 60;
    return 54;
}

// Text on the left, the board on the right, as on the landing page.
function card(text: React.ReactNode, board: React.ReactNode): ImageResponse {
    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: PAD,
                backgroundColor: CHARCOAL,
                color: FOREGROUND,
                fontFamily: "Inter",
            }}
        >
            {text}
            {board}
        </div>,
        { ...OG_SIZE, fonts: FONTS },
    );
}

function Text({ children }: { children: React.ReactNode }) {
    return (
        <div
            style={{
                display: "flex",
                flexDirection: "column",
                width: OG_SIZE.width - 2 * PAD - (BOARD + 24) - 64,
                height: "100%",
                paddingTop: 4,
                paddingBottom: 4,
            }}
        >
            {children}
        </div>
    );
}

// The site header's wordmark: a brass king in a tile, then the name.
function Wordmark({ size }: { size: number }) {
    const k = Math.round(size * 0.62);
    return (
        <div style={{ display: "flex", alignItems: "center" }}>
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: size,
                    height: size,
                    borderRadius: size * 0.1875,
                    backgroundColor: "rgba(224, 179, 100, 0.15)",
                    border: "1px solid rgba(224, 179, 100, 0.4)",
                }}
            >
                <svg
                    width={k}
                    height={k}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={BRASS}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                >
                    {KING_PATHS.map((d) => (
                        <path key={d} d={d} />
                    ))}
                </svg>
            </div>
            <div
                style={{
                    display: "flex",
                    marginLeft: Math.round(size * 0.3),
                    fontFamily: "Newsreader",
                    fontSize: Math.round(size * 0.8),
                    color: FOREGROUND,
                }}
            >
                Chesshouse
            </div>
        </div>
    );
}

function Title({
    size,
    style,
    children,
}: {
    size: number;
    style?: React.CSSProperties;
    children: React.ReactNode;
}) {
    return (
        <div
            style={{
                display: "flex",
                fontFamily: "Newsreader",
                fontWeight: 500,
                fontSize: size,
                lineHeight: 1.06,
                letterSpacing: "-0.01em",
                color: FOREGROUND,
                ...style,
            }}
        >
            {children}
        </div>
    );
}

function Meta({ style, children }: { style?: React.CSSProperties; children: React.ReactNode }) {
    return (
        <div
            style={{
                display: "flex",
                fontFamily: "Inter",
                fontSize: 28,
                lineHeight: 1.3,
                color: MUTED,
                ...style,
            }}
        >
            {children}
        </div>
    );
}

// "1.e4 e5 2.♘f3 ♘c6 3.♗c4", wrapping between moves.
function Moves({ sans, style }: { sans: string[]; style?: React.CSSProperties }) {
    return (
        // Centre, not baseline: a move that starts with a figurine would put the image's
        // bottom edge on the baseline.
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", ...style }}>
            {sans.map((san, i) => (
                <MoveText
                    key={i}
                    san={san}
                    prefix={i % 2 === 0 ? `${i / 2 + 1}.` : undefined}
                    color={FOREGROUND}
                    size={32}
                    style={{ marginRight: 12 }}
                />
            ))}
        </div>
    );
}

// One move in figurine notation: the move number in muted text, then the piece as a solid
// silhouette in the text colour (lib/og-board.tsx), then the rest of the SAN.
function MoveText({
    san,
    prefix,
    color,
    size,
    style,
}: {
    san: string;
    prefix?: string;
    color: string;
    size: number;
    style?: React.CSSProperties;
}) {
    const piece = /^[KQRBN]/.exec(san)?.[0];
    const glyph = Math.round(size * 1.05);
    return (
        <div
            style={{
                display: "flex",
                alignItems: "center",
                fontFamily: "Newsreader",
                fontSize: size,
                lineHeight: 1.3,
                color,
                ...style,
            }}
        >
            {prefix && <span style={{ color: MUTED }}>{prefix}</span>}
            {piece && (
                <img
                    src={figurineSrc(piece, color)}
                    width={glyph}
                    height={glyph}
                    alt=""
                    style={{
                        marginTop: -Math.round(size * 0.14),
                        marginLeft: Math.round(size * -0.04),
                        marginRight: Math.round(size * -0.02),
                    }}
                />
            )}
            <span>{piece ? san.slice(1) : san}</span>
        </div>
    );
}
