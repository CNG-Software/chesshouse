// Every line of every opening, as the "Your games" analysis needs it (lib/game-insights.ts
// BookLine), as static JSON (/data/book) generated at build time. /review/games fetches it, so
// no lesson data ships in a client bundle. Content order is kept: the analysis breaks ties by it.
import { lineKey, openings } from "@chesshouse/openings";
import type { BookLine } from "@/lib/game-insights";

export const dynamic = "force-static";

// The analysis compares SAN as text, and a game's movetext has its check signs stripped.
const bare = (san: string) => san.replace(/[+#]/g, "");

export function GET() {
    const book: BookLine[] = openings.flatMap((o) =>
        o.lines.map((l) => ({
            key: lineKey(o.slug, l.id),
            slug: o.slug,
            opening: o.name,
            side: o.side,
            kind: l.kind,
            familyPly: l.familyPly,
            sans: l.steps.map((s) => bare(s.san)),
            ucis: l.steps.map((s) => s.uci),
            name: l.name,
        })),
    );
    return Response.json(book);
}
