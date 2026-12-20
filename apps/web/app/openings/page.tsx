import type { Metadata } from "next";
import { Repertoire } from "@/components/openings/repertoire";
import { ogAlt, shareMetadata } from "@/lib/share";
import { allSummaries, shelves } from "@/lib/summaries";

const description = "Modern chess openings for White and Black, taught move by move.";

export const metadata: Metadata = {
    title: "Openings",
    description,
    ...shareMetadata({
        title: "Openings",
        description,
        path: "/openings",
        image: { path: "/opengraph-image", alt: ogAlt.site },
    }),
};

export default function OpeningsPage() {
    return (
        <main className="mx-auto max-w-5xl px-4 py-14">
            <h1 className="font-display text-5xl leading-tight sm:text-6xl">Build a repertoire</h1>
            <p className="mt-4 max-w-[60ch] font-serif text-xl leading-relaxed text-foreground/85">
                One opening for White and one answer each to 1.e4 and 1.d4 is a complete repertoire.
                Each opening below is taught line by line, with every move explained.
            </p>
            <Repertoire shelves={shelves(allSummaries())} />
        </main>
    );
}
