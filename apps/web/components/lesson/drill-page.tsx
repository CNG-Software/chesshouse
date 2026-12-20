"use client";

// The drill page's client half: the heading and the drill. `?from=<ply>` (a trouble spot, linked
// from /review) turns it into a short practice run around that move. The page is static, so the
// query is read after mount: the server and the first client render are always the full drill.
import { useEffect, useState } from "react";
import type { Line, Side } from "@chesshouse/openings";
import { lineKey } from "@chesshouse/openings/keys";
import { DrillView } from "@/components/lesson/drill-view";
import { dropTrouble, readProgress } from "@/lib/progress";

type Props = { slug: string; side: Side; line: Line; openingName: string };

export function DrillPage({ slug, side, line, openingName }: Props) {
    const [practice, setPractice] = useState<number | null>(null);

    useEffect(() => {
        const raw = new URLSearchParams(window.location.search).get("from");
        if (raw === null) return;
        const ply = /^\d+$/.test(raw) ? Number(raw) : -1;
        const step = line.steps[ply];
        const key = lineKey(slug, line.id);
        const spot = readProgress().lines[key]?.trouble?.spots[String(ply)];
        // A spot recorded for another move, or past the end of a now shorter line, means the
        // lesson changed since: drop it.
        if (spot && (!step || spot.uci !== step.uci)) dropTrouble(key, ply);
        if (!step || step.color !== side || (spot && spot.uci !== step.uci)) {
            window.history.replaceState(null, "", window.location.pathname);
            return;
        }
        setPractice(ply);
    }, [slug, side, line]);

    function wholeLine() {
        window.history.replaceState(null, "", window.location.pathname);
        setPractice(null);
    }

    return (
        <>
            <h1 className="mb-2 font-display text-2xl leading-tight sm:mb-8 sm:text-5xl sm:leading-none lg:mt-3">
                {line.name}
                <span className="ml-2 align-middle max-sm:whitespace-nowrap text-sm text-muted-foreground sm:ml-3 sm:text-base">
                    {practice === null ? "Drill from memory" : "Practise a trouble spot"}
                </span>
            </h1>
            <DrillView
                key={practice ?? "full"}
                slug={slug}
                side={side}
                line={line}
                openingName={openingName}
                practice={practice === null ? undefined : { ply: practice }}
                onWholeLine={wholeLine}
            />
        </>
    );
}
