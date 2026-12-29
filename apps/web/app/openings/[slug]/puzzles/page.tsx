import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getOpening, openings } from "@chesshouse/openings";
import { getPuzzles } from "@chesshouse/openings/puzzles";
import { OpeningPuzzles } from "@/components/puzzles/opening-puzzles";
import { ogAlt, shareMetadata } from "@/lib/share";

type Params = { params: Promise<{ slug: string }> };

// An opening without puzzles has no page (and its own page shows no Puzzles section).
export function generateStaticParams() {
    return openings.filter((o) => getPuzzles(o.slug).length > 0).map((o) => ({ slug: o.slug }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
    const o = getOpening((await params).slug);
    if (!o) return {};
    const title = `Puzzles: ${o.name}`;
    const description = `${getPuzzles(o.slug).length} puzzles from real games in the ${o.name}: play ${o.side === "white" ? "White" : "Black"} and find the best move.`;
    return {
        title,
        description,
        ...shareMetadata({
            title,
            description,
            path: `/openings/${o.slug}/puzzles`,
            // The opening's own card.
            image: { path: `/openings/${o.slug}/opengraph-image`, alt: ogAlt.opening(o) },
        }),
    };
}

export default async function Page({ params }: Params) {
    const opening = getOpening((await params).slug);
    if (!opening) notFound();
    const puzzles = getPuzzles(opening.slug);
    if (puzzles.length === 0) notFound();

    return (
        <main className="mx-auto max-w-6xl px-4 pb-8 pt-2 sm:pt-6">
            <Link
                href={`/openings/${opening.slug}`}
                className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:min-h-0"
            >
                <ChevronLeft className="size-4" aria-hidden /> {opening.name}
            </Link>
            <OpeningPuzzles slug={opening.slug} name={opening.name} puzzles={puzzles} />
        </main>
    );
}
