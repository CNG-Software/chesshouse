import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getLine, openings } from "@chesshouse/openings";
import { DrillView } from "@/components/lesson/drill-view";

type Params = { params: Promise<{ slug: string; line: string }> };

export function generateStaticParams() {
    return openings.flatMap((o) => o.lines.map((l) => ({ slug: o.slug, line: l.id })));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
    const { slug, line } = await params;
    const found = getLine(slug, line);
    return found ? { title: `Drill: ${found.opening.name}, ${found.line.name}` } : {};
}

export default async function Page({ params }: Params) {
    const { slug, line: lineId } = await params;
    const found = getLine(slug, lineId);
    if (!found) notFound();
    const { opening, line } = found;

    return (
        <main className="mx-auto max-w-6xl px-4 py-8">
            <Link
                href={`/openings/${slug}`}
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
                <ChevronLeft className="size-4" aria-hidden /> {opening.name}
            </Link>
            <h1 className="mb-8 mt-3 font-display text-4xl sm:text-5xl">
                {line.name}
                <span className="ml-3 align-middle text-base text-muted-foreground">
                    Drill from memory
                </span>
            </h1>
            <DrillView slug={slug} side={opening.side} line={line} openingName={opening.name} />
        </main>
    );
}
