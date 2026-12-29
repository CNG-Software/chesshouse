// One opening's puzzles as static JSON (/data/openings/<slug>/puzzles), generated at build time.
// Review fetches these for the openings it needs (lib/opening-puzzles.ts).
import { getOpening, openings } from "@chesshouse/openings";
import { getPuzzles } from "@chesshouse/openings/puzzles";
import type { OpeningPuzzles } from "@/lib/opening-puzzles";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return openings.map((o) => ({ slug: o.slug }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const o = getOpening(slug);
    if (!o) return new Response("Not found", { status: 404 });
    const data: OpeningPuzzles = { slug: o.slug, name: o.name, puzzles: getPuzzles(o.slug) };
    return Response.json(data);
}
