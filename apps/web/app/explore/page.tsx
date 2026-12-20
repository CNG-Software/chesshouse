import type { Metadata } from "next";
import { openings } from "@chesshouse/openings";
import { epdOf } from "@chesshouse/shared/chess";
import { ExploreView, type CourseHit } from "@/components/explore/explore-view";
import { ogAlt, shareMetadata } from "@/lib/share";

const description = "Play moves or search to find any named chess opening.";

export const metadata: Metadata = {
    title: "Explore",
    description,
    ...shareMetadata({
        title: "Explore",
        description,
        path: "/explore",
        image: { path: "/opengraph-image", alt: ogAlt.site },
    }),
};

export default function ExplorePage() {
    // Positions our lessons pass through, so the explorer can point to a lesson from there.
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
        <main className="mx-auto max-w-6xl px-4 py-10">
            <h1 className="font-display text-5xl sm:text-6xl">Explore</h1>
            <p className="mt-2 max-w-2xl text-muted-foreground">
                Play moves for both sides to see which opening you&apos;re in, or search more than
                3,000 named lines.
            </p>
            <ExploreView course={Object.fromEntries(course)} />
        </main>
    );
}
