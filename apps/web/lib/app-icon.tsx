// The app's icons (favicon, Apple touch icon, the manifest's PNGs), drawn at build time with
// next/og: the wordmark's king in brass on the dark mode's warm charcoal. Server only; no
// binary files are checked in.
import { ImageResponse } from "next/og";
import { KING_PATHS } from "@/lib/king-paths";
import { MODE_BACKGROUND } from "@/lib/theme-config";

// The dark mode's --primary, oklch(0.79 0.11 80) in app/globals.css, as sRGB hex: Satori
// (next/og) doesn't read oklch.
export const BRASS = "#e0b364";
export const CHARCOAL = MODE_BACKGROUND.dark;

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
