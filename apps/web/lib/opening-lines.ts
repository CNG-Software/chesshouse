"use client";

// Loads full lessons in the browser, one opening at a time, from the static JSON route
// (app/data/openings/[slug]). For pages that only know after mount which lines they need.
import { useEffect, useState } from "react";
import type { Line, Side } from "@chesshouse/openings";
import { lineKey } from "@chesshouse/openings/keys";

export type OpeningLines = { slug: string; name: string; side: Side; lines: Line[] };

// A drillable line with what the drill needs to know about its opening.
export type LoadedLine = { key: string; slug: string; side: Side; openingName: string; line: Line };

const cache = new Map<string, Promise<OpeningLines>>();

function load(slug: string): Promise<OpeningLines> {
    let p = cache.get(slug);
    if (!p) {
        p = fetch(`/data/openings/${encodeURIComponent(slug)}`).then((r) => {
            if (!r.ok) throw new Error(`lesson ${slug}: ${r.status}`);
            return r.json() as Promise<OpeningLines>;
        });
        p.catch(() => cache.delete(slug)); // a failed load can be retried
        cache.set(slug, p);
    }
    return p;
}

// The lines of the given openings, or null while they load. `failed` is set if any load failed.
export function useOpeningLines(slugs: string[] | null): {
    lines: LoadedLine[] | null;
    failed: boolean;
} {
    const want = slugs ? [...new Set(slugs)].sort().join(",") : null;
    const [state, setState] = useState<{ for: string; lines: LoadedLine[] } | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (want === null) return;
        let live = true;
        const list = want ? want.split(",") : [];
        Promise.all(list.map(load))
            .then((all) => {
                if (!live) return;
                const lines = all.flatMap((o) =>
                    o.lines.map((line) => ({
                        key: lineKey(o.slug, line.id),
                        slug: o.slug,
                        side: o.side,
                        openingName: o.name,
                        line,
                    })),
                );
                setState({ for: want, lines });
                setFailed(false);
            })
            .catch(() => live && setFailed(true));
        return () => {
            live = false;
        };
    }, [want]);

    return { lines: state && state.for === want ? state.lines : null, failed };
}
