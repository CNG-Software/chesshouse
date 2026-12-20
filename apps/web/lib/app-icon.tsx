// The app's icons (favicon, Apple touch icon, the manifest's PNGs), drawn at build time with
// next/og: the wordmark's king in brass on the dark mode's warm charcoal. Server only; no
// binary files are checked in.
import { ImageResponse } from "next/og";
import { MODE_BACKGROUND } from "@/lib/theme-config";

// The dark mode's --primary, oklch(0.79 0.11 80) in app/globals.css, as sRGB hex: Satori
// (next/og) doesn't read oklch.
export const BRASS = "#e0b364";
export const CHARCOAL = MODE_BACKGROUND.dark;

// lucide's ChessKing (ISC licence, Lucide Icons and Contributors), the mark in
// components/wordmark.tsx. A 24-unit stroke icon.
export const KING_PATHS = [
    "M4 20a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z",
    "m6.7 18-1-1C4.35 15.682 3 14.09 3 12a5 5 0 0 1 4.95-5c1.584 0 2.7.455 4.05 1.818C13.35 7.455 14.466 7 16.05 7A5 5 0 0 1 21 12c0 2.082-1.359 3.673-2.7 5l-1 1",
    "M10 4h4",
    "M12 2v6.818",
];

type IconOptions = {
    size: number;
    // The king's box as a share of the canvas. The glyph fills about 80% of its box.
    king: number;
    // A rounded tile with transparent corners and a brass hairline, like the wordmark's tile.
    // Without it the background is a full-bleed square (the manifest's icons, which the
    // platform masks itself).
    tile?: boolean;
};

export function appIcon({ size, king, tile = false }: IconOptions): ImageResponse {
    const k = Math.round(size * king);
    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: CHARCOAL,
                ...(tile && {
                    borderRadius: size * 0.1875, // rounded-md on the 32px tile
                    border: `${Math.max(1, Math.round(size / 32))}px solid rgba(224, 179, 100, 0.4)`,
                }),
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
        </div>,
        { width: size, height: size },
    );
}
