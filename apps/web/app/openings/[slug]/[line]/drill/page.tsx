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
        <main className="mx-auto max-w-6xl px-4 py-8">
            <Link
                href={`/openings/${slug}`}
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
                <ChevronLeft className="size-4" aria-hidden /> {opening.name}
            </Link>
            <DrillPage slug={slug} side={opening.side} line={line} openingName={opening.name} />
        </main>
    );
}
