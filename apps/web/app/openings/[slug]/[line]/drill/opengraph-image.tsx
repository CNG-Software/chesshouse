// The share card for /openings/<slug>/<line>/drill, prerendered for every line.
import { notFound } from "next/navigation";
import { getLine, openings } from "@chesshouse/openings";
import { lineCard } from "@/lib/og-card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/share";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
// Generic, because this export can't vary with the params. The page lists this image itself
// with the line's own alt text (lib/share.ts), and that is the one that gets used.
export const alt = "The position at the end of a chess opening line";

export function generateStaticParams() {
    return openings.flatMap((o) => o.lines.map((l) => ({ slug: o.slug, line: l.id })));
}
export const dynamicParams = false;

export default async function Image({
    params,
}: {
    params: Promise<{ slug: string; line: string }>;
}) {
    const { slug, line } = await params;
    const found = getLine(slug, line);
    if (!found) notFound();
    return lineCard(found.opening, found.line);
}
