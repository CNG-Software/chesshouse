"use client";

// Opening explorer: play moves for both sides and see the Lichess name of the position
// (matched by position, so transpositions count), named continuations from here, and any
// of our lessons that pass through it. Or search the catalog by name or ECO code.
// The catalog (~3,900 positions) loads after the page is on screen, so the board is instant.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RotateCcw, Search, Undo2 } from "lucide-react";
import type { CatalogEntry } from "@chesshouse/openings";
import { START_FEN, epdOf, newGame, trySan, tryMove, uciSquares } from "@chesshouse/shared/chess";
import { BoardFrame, LazyBoard } from "@/components/board/lazy-board";
import { Move, MoveLine } from "@/components/figurine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type CourseHit = { slug: string; lineId: string; label: string };
type Played = { san: string; uci: string; fen: string };
type Catalog = typeof import("@chesshouse/openings/catalog");

const sansOf = (e: CatalogEntry) =>
    e.moves
        .replace(/\d+\.\s*/g, "")
        .split(/\s+/)
        .filter(Boolean);

export function ExploreView({ course }: { course: Record<string, CourseHit[]> }) {
    const [moves, setMoves] = useState<Played[]>([]);
    const [orientation, setOrientation] = useState<"white" | "black">("white");
    const [query, setQuery] = useState("");
    const [cat, setCat] = useState<Catalog | null>(null);

    useEffect(() => {
        let live = true;
        void import("@chesshouse/openings/catalog").then((m) => live && setCat(m));
        return () => {
            live = false;
        };
    }, []);

    const fen = moves.at(-1)?.fen ?? START_FEN;
    const sans = moves.map((m) => m.san);

    // The deepest named position along the moves played so far.
    let named: CatalogEntry | undefined;
    let namedAt = 0;
    for (let i = moves.length; cat && i > 0 && !named; i--) {
        named = cat.nameOf(epdOf(moves[i - 1]!.fen));
        if (named) namedAt = i;
    }

    const key = sans.join(" ");
    const continuations = useMemo(() => {
        if (!cat) return [];
        const seen = new Map<string, CatalogEntry>();
        for (const e of cat.catalog) {
            if (e.plies !== sans.length + 1) continue;
            const s = sansOf(e);
            if (s.slice(0, -1).join(" ") !== key) continue;
            const next = s.at(-1)!;
            if (!seen.has(next)) seen.set(next, e);
        }
        return [...seen.entries()].slice(0, 12);
    }, [cat, key, sans.length]);

    const results = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!cat || q.length < 2) return [];
        return cat.catalog
            .filter((e) => e.name.toLowerCase().includes(q) || e.eco.toLowerCase() === q)
            .slice(0, 40);
    }, [cat, query]);

    const lessons = course[epdOf(fen)] ?? [];

    function play(from: string, to: string, promotion?: string): boolean {
        const game = newGame(fen);
        const applied = tryMove(game, { from, to, promotion: promotion as never });
        if (!applied) return false;
        setMoves((m) => [...m, { san: applied.san, uci: applied.uci, fen: applied.fenAfter }]);
        return true;
    }

    function load(sequence: string[]) {
        const game = newGame();
        const out: Played[] = [];
        for (const san of sequence) {
            const a = trySan(game, san);
            if (!a) break;
            out.push({ san: a.san, uci: a.uci, fen: a.fenAfter });
        }
        setMoves(out);
    }

    const sinceMove = named && namedAt < moves.length ? Math.ceil(namedAt / 2) : null;

    return (
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,32rem)_1fr] lg:gap-14">
            <div className="mx-auto w-full max-w-[32rem]">
                <BoardFrame>
                    <LazyBoard
                        fen={fen}
                        orientation={orientation}
                        interactive
                        anySide
                        lastMove={moves.length ? uciSquares(moves.at(-1)!.uci) : null}
                        onMove={play}
                    />
                </BoardFrame>
                <div className="mt-7 flex flex-wrap justify-center gap-2">
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setMoves((m) => m.slice(0, -1))}
                        disabled={!moves.length}
                    >
                        <Undo2 aria-hidden /> Take back
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setMoves([])}
                        disabled={!moves.length}
                    >
                        <RotateCcw aria-hidden /> Start over
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setOrientation((o) => (o === "white" ? "black" : "white"))}
                    >
                        Flip board
                    </Button>
                </div>
            </div>

            <div className="flex flex-col gap-10">
                <section aria-live="polite">
                    <p className="text-muted-foreground">
                        {named
                            ? `${named.eco}${sinceMove ? `, named at move ${sinceMove}` : ""}`
                            : moves.length
                              ? "No name for this position"
                              : "Make a move for either side"}
                    </p>
                    <h2 className="mt-1 font-display text-4xl leading-tight">
                        {named?.name ?? (moves.length ? "Off the map" : "The starting position")}
                    </h2>
                    {sans.length > 0 && (
                        <p className="mt-3 font-serif text-lg leading-8">
                            <MoveLine sans={sans} />
                        </p>
                    )}
                    {lessons.length > 0 && (
                        <div className="mt-5 border-l-2 border-primary pl-4">
                            <p className="text-muted-foreground">Taught in these lessons:</p>
                            <ul className="mt-1 grid gap-1">
                                {lessons.slice(0, 4).map((h) => (
                                    <li key={`${h.slug}/${h.lineId}`}>
                                        <Link
                                            className="font-serif text-lg text-primary underline-offset-4 hover:underline"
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

                {continuations.length > 0 && (
                    <section aria-labelledby="next-moves">
                        <h3 id="next-moves" className="font-display text-2xl">
                            Named moves from here
                        </h3>
                        <ul className="mt-3 divide-y divide-border/60">
                            {continuations.map(([san, e]) => (
                                <li key={san}>
                                    <button
                                        type="button"
                                        onClick={() => load([...sans, san])}
                                        className="flex w-full items-baseline gap-4 rounded px-2 py-2 text-left hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <Move
                                            san={san}
                                            className="w-14 shrink-0 font-serif text-lg text-primary"
                                        />
                                        <span className="truncate">{e.name}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                <section aria-labelledby="search">
                    <h3 id="search" className="font-display text-2xl">
                        Find an opening by name
                    </h3>
                    <label className="relative mt-3 block">
                        <span className="sr-only">Opening name or ECO code</span>
                        <Search
                            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden
                        />
                        <Input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={
                                cat
                                    ? "Najdorf, Catalan, or a code like B90"
                                    : "Loading the catalog…"
                            }
                            disabled={!cat}
                            className="pl-9"
                        />
                    </label>
                    {results.length > 0 && (
                        <ul className="mt-3 grid max-h-96 gap-0.5 overflow-y-auto">
                            {results.map((e) => (
                                <li key={`${e.eco}-${e.moves}`}>
                                    <button
                                        type="button"
                                        onClick={() => load(sansOf(e))}
                                        className="w-full rounded px-2 py-2 text-left hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <span className="block">
                                            {e.name}
                                            <span className="ml-2 text-sm text-muted-foreground">
                                                {e.eco}
                                            </span>
                                        </span>
                                        <span className="block truncate font-serif text-muted-foreground">
                                            <MoveLine sans={sansOf(e)} />
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {query.trim().length >= 2 && cat && results.length === 0 && (
                        <p className="mt-3 text-muted-foreground">
                            No named opening matches “{query.trim()}”. Try part of the name, like
                            “Indian”.
                        </p>
                    )}
                </section>
            </div>
        </div>
    );
}
