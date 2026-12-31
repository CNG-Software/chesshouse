"use client";

// The text beside the analysis board: the deepest opening name along the moves on the board
// (matched by position, so transpositions count; nothing when there's none, as from most
// diagrams), the moves with a place in them, how the game ended, the lessons that teach this
// position, and the legal moves from here that lead to a named one.
import { useMemo } from "react";
import Link from "next/link";
import type { CatalogEntry } from "@chesshouse/openings";
import { START_FEN, epdOf } from "@chesshouse/shared/chess";
import { namedMoves, namesOf } from "@/components/analysis/named-moves";
import { Move, MoveLine } from "@/components/figurine";
import { SoftButton } from "@/components/games/soft-button";
import { endOf, fenAt, type Analysis } from "@/lib/analysis";

export type Catalog = typeof import("@chesshouse/openings/catalog");
export type CourseHit = { slug: string; lineId: string; label: string };

const END_TEXT = { checkmate: "Checkmate", stalemate: "Stalemate" };

export function AnalysisText({
    analysis,
    cat,
    lessonsAt,
    onStep,
    onPlay,
}: {
    analysis: Analysis;
    cat: Catalog | null; // null while it loads
    lessonsAt: Record<string, CourseHit[]>; // by EPD
    onStep: (at: number) => void;
    onPlay: (uci: string) => void;
}) {
    const { start, moves, at } = analysis;
    const fen = fenAt(analysis);
    const usual = start === START_FEN;
    const blackFirst = start.split(" ")[1] === "b";
    const end = useMemo(() => endOf(fen), [fen]);
    const named = useMemo(() => (cat ? deepestName(cat, analysis) : null), [cat, analysis]);
    const names = useMemo(() => (cat ? namesOf(cat.catalog) : null), [cat]);
    const next = useMemo(() => (names ? namedMoves(names, fen) : []), [names, fen]);
    const lessons = lessonsAt[epdOf(fen)] ?? [];

    const heading = named?.name ?? (usual && at === 0 ? "The starting position" : null);
    const above = !named
        ? "Make a move for either side"
        : named.at === at
          ? "Named position"
          : named.at === 0
            ? "Named at the start"
            : `Named at move ${Math.floor((named.at - 1 + (blackFirst ? 1 : 0)) / 2) + 1}`;

    // With nothing to show (a diagram without a name) the section leaves no gap of its own.
    const blank = !heading && !end && !moves.length && !lessons.length;

    return (
        <>
            <section aria-label="Position" className={blank ? "-mb-8 sm:-mb-10" : undefined}>
                {heading && <p className="text-muted-foreground">{above}</p>}
                {/* Always there, so a new name or the end of the game is read out politely. */}
                <div aria-live="polite">
                    {heading && (
                        <h2 className="mt-1 font-display text-3xl leading-tight sm:text-4xl">
                            {heading}
                        </h2>
                    )}
                    {end && <p className="mt-2 font-serif text-xl">{END_TEXT[end]}</p>}
                </div>
                {moves.length > 0 && (
                    <div role="group" aria-label="Moves" className="mt-3">
                        <p className="font-serif text-lg leading-8">
                            <MoveLine
                                sans={moves.map((m) => m.san)}
                                blackFirst={blackFirst}
                                at={at}
                                onStep={onStep}
                            />
                        </p>
                        {!usual && (
                            <SoftButton
                                variant="link"
                                className="mt-1 h-11 px-0 sm:h-9"
                                onClick={() => onStep(0)}
                                off={at === 0}
                            >
                                Back to the diagram
                            </SoftButton>
                        )}
                    </div>
                )}
                {lessons.length > 0 && (
                    <div className="mt-5 border-l-2 border-primary pl-4">
                        <h3 className="text-muted-foreground">Taught in these lessons</h3>
                        <ul className="mt-1 grid gap-1">
                            {lessons.slice(0, 4).map((h) => (
                                <li key={`${h.slug}/${h.lineId}`}>
                                    <Link
                                        className="inline-flex items-center font-serif text-lg text-primary underline-offset-4 hover:underline max-sm:min-h-11"
                                        href={`/openings/${h.slug}/${h.lineId}/learn`}
                                    >
                                        {h.label}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </section>

            {next.length > 0 && (
                <section aria-labelledby="named-moves">
                    <h3 id="named-moves" className="font-display text-2xl">
                        Named moves from here
                    </h3>
                    <ul className="card-group mt-3 divide-y divide-border">
                        {next.map(({ uci, san, name }) => (
                            <li key={uci}>
                                <button
                                    type="button"
                                    onClick={() => onPlay(uci)}
                                    className="flex min-h-11 w-full items-baseline gap-4 rounded px-4 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-2"
                                >
                                    <Move
                                        san={san}
                                        className="w-14 shrink-0 font-serif text-lg text-primary"
                                    />
                                    <span className="min-w-0">{name}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </>
    );
}

// The last position with a name among those on the board so far, and how many moves in it is.
function deepestName(cat: Catalog, a: Analysis): { name: string; at: number } | null {
    for (let at = a.at; at >= 0; at--) {
        const entry: CatalogEntry | undefined = cat.nameOf(epdOf(fenAt(a, at)));
        if (entry) return { name: entry.name, at };
    }
    return null;
}
