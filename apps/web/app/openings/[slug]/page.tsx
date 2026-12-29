import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getOpening, openings } from "@chesshouse/openings";
import { puzzleIds } from "@chesshouse/openings/puzzles";
import { MiniBoard } from "@/components/board/mini-board";
import { StarButton } from "@/components/openings/star-button";
import { MoveLine } from "@/components/figurine";
import { LineList } from "@/components/openings/line-list";
import { PuzzleSection } from "@/components/puzzles/puzzle-section";
import { ogAlt, shareMetadata } from "@/lib/share";
import { summarize } from "@/lib/summaries";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
    return openings.map((o) => ({ slug: o.slug }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
    const o = getOpening((await params).slug);
    if (!o) return {};
    const path = `/openings/${o.slug}`;
    return {
        title: o.name,
        description: o.summary,
        ...shareMetadata({
            title: o.name,
            description: o.summary,
            path,
            image: { path: `${path}/opengraph-image`, alt: ogAlt.opening(o) },
        }),
    };
}

export default async function OpeningPage({ params }: Params) {
    const opening = getOpening((await params).slug);
    if (!opening) notFound();
    const summary = summarize(opening);
    const mainLines = summary.lines.filter((l) => l.kind !== "sideline");
    const sidelines = summary.lines.filter((l) => l.kind === "sideline");
    const puzzles = puzzleIds(opening.slug);
    const role =
        opening.side === "white"
            ? "An opening for White"
            : opening.against === "e4"
              ? "An answer to 1.e4"
              : "An answer to 1.d4";

    return (
        <main className="mx-auto max-w-5xl px-4 py-10">
            <Link
                href="/openings"
                className="-my-3 inline-flex items-center gap-1 py-3 text-sm text-muted-foreground hover:text-foreground"
            >
                <ChevronLeft className="size-4" aria-hidden /> All openings
            </Link>

            <header className="mt-8 grid items-center gap-10 md:grid-cols-[1fr_17rem]">
                <div>
                    <p className="text-muted-foreground">
                        {role}, {opening.level} level
                    </p>
                    <h1 className="mt-2 font-display text-5xl leading-[1.05] sm:text-6xl">
                        {opening.name}
                    </h1>
                    <p className="mt-3 text-lg text-muted-foreground">
                        <MoveLine sans={summary.key.sans} />
                    </p>
                    <p className="mt-6 max-w-[60ch] font-serif text-xl leading-relaxed text-foreground/90">
                        {opening.summary}
                    </p>
                    <StarButton slug={opening.slug} name={opening.name} labelled className="mt-6" />
                </div>
                <MiniBoard
                    fen={summary.key.fen}
                    orientation={opening.side}
                    arrow={summary.key.arrow}
                    label={`${opening.name}: the key position`}
                    className="mx-auto w-full max-w-72 shadow-board"
                />
            </header>

            <div className="mt-16 grid gap-12 lg:grid-cols-[1fr_1.5fr]">
                <section aria-labelledby="ideas">
                    <h2 id="ideas" className="font-display text-3xl">
                        The ideas behind it
                    </h2>
                    <ul className="mt-5 grid gap-4">
                        {opening.ideas.map((idea) => (
                            <li
                                key={idea}
                                className="border-l-2 border-primary/60 pl-4 font-serif text-lg leading-relaxed text-foreground/90"
                            >
                                {idea}
                            </li>
                        ))}
                    </ul>
                </section>
                <div>
                    <section aria-labelledby="lines">
                        <h2 id="lines" className="font-display text-3xl">
                            {mainLines.length === 1
                                ? "1 line to learn"
                                : `${mainLines.length} lines to learn`}
                        </h2>
                        <LineList slug={opening.slug} side={opening.side} lines={mainLines} />
                    </section>
                    {sidelines.length > 0 && (
                        <section aria-labelledby="sidelines" className="mt-14">
                            <h2 id="sidelines" className="font-display text-3xl">
                                If your opponent leaves the book
                            </h2>
                            <p className="mt-2 text-muted-foreground">
                                Short lines for the most common early surprises.
                            </p>
                            <LineList slug={opening.slug} side={opening.side} lines={sidelines} />
                        </section>
                    )}
                    {puzzles.length > 0 && (
                        <PuzzleSection slug={opening.slug} side={opening.side} ids={puzzles} />
                    )}
                </div>
            </div>
        </main>
    );
}
