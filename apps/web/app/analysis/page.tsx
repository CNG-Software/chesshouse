import type { Metadata } from "next";
import { openings } from "@chesshouse/openings";
import { epdOf } from "@chesshouse/shared/chess";
import type { CourseHit } from "@/components/analysis/analysis-text";
import { AnalysisView } from "@/components/analysis/analysis-view";
import { ogAlt, shareMetadata } from "@/lib/share";

const description =
    "Read a chess diagram from a picture, play moves for both sides, and find any named opening.";

export const metadata: Metadata = {
    title: "Analysis",
    description,
    ...shareMetadata({
        title: "Analysis",
        description,
        path: "/analysis",
        image: { path: "/opengraph-image", alt: ogAlt.site },
    }),
};

export default function AnalysisPage() {
    // Positions our lessons pass through, so the board can point to a lesson from there.
    const course = new Map<string, CourseHit[]>();
    for (const o of openings) {
        for (const l of o.lines) {
            for (const s of l.steps) {
                const epd = epdOf(s.fenAfter);
                const hits = course.get(epd) ?? [];
                if (!hits.some((h) => h.slug === o.slug && h.lineId === l.id)) {
                    hits.push({ slug: o.slug, lineId: l.id, label: `${o.name}: ${l.name}` });
                }
                course.set(epd, hits);
            }
        }
    }
    return (
        <main className="mx-auto max-w-6xl px-4 pb-10 pt-3 sm:pt-10">
            <h1 className="font-display text-3xl leading-tight sm:text-6xl sm:leading-none">
                Analysis
            </h1>
            <p className="mt-2 max-w-2xl text-muted-foreground max-sm:hidden">
                Bring a diagram from a book or a screenshot, or play moves for both sides.
            </p>
            <AnalysisView course={Object.fromEntries(course)} />
        </main>
    );
}
