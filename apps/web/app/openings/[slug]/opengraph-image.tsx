// The share card for /openings/<slug>, prerendered for every opening.
import { notFound } from "next/navigation";
import { getOpening, openings } from "@chesshouse/openings";
import { openingCard } from "@/lib/og-card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/share";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
// Generic, because this export can't vary with the params. The page lists this image itself
// with the opening's own alt text (lib/share.ts), and that is the one that gets used.
export const alt = "A chess opening's key position on a chessboard";

export function generateStaticParams() {
    return openings.map((o) => ({ slug: o.slug }));
}
export const dynamicParams = false;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
    const opening = getOpening((await params).slug);
    if (!opening) notFound();
    return openingCard(opening);
}
