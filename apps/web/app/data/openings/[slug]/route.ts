// One opening's full lessons as static JSON (/data/openings/<slug>), generated at build time.
// Pages that only learn in the browser which lines they need (review, repertoire drill) fetch
// these instead of shipping every lesson in their HTML.
import { getOpening, openings } from "@chesshouse/openings";
import type { OpeningLines } from "@/lib/opening-lines";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return openings.map((o) => ({ slug: o.slug }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const o = getOpening(slug);
    if (!o) return new Response("Not found", { status: 404 });
    const data: OpeningLines = { slug: o.slug, name: o.name, side: o.side, lines: o.lines };
    return Response.json(data);
}
