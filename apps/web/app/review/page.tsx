import type { Metadata } from "next";
import { lineKey, openings } from "@chesshouse/openings";
import { ReviewView, type ReviewLine } from "@/components/review/review-view";

export const metadata: Metadata = { title: "Review" };

export default function ReviewPage() {
    const lines: ReviewLine[] = openings.flatMap((o) =>
        o.lines.map((line) => ({
            key: lineKey(o.slug, line.id),
            slug: o.slug,
            side: o.side,
            openingName: o.name,
            line,
        })),
    );
    return (
        <main className="mx-auto max-w-6xl px-4 py-10">
            <ReviewView lines={lines} />
        </main>
    );
}
