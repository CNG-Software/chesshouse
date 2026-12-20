import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getLine, openings } from "@chesshouse/openings";
import { DrillPage } from "@/components/lesson/drill-page";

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
        <main className="mx-auto max-w-6xl px-4 pb-8 pt-2 sm:pt-6 lg:pt-8">
            {/* 44px tall below lg; the text centres in it, so that slack stands in for the
                heading's top margin and the page looks the same. */}
            <Link
                href={`/openings/${slug}`}
                className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:min-h-0"
            >
                <ChevronLeft className="size-4" aria-hidden /> {opening.name}
            </Link>
            <DrillPage slug={slug} side={opening.side} line={line} openingName={opening.name} />
        </main>
    );
}
