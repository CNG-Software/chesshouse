"use client";

// Plays a fixed list of puzzles one after another, then shows the caller's finish screen.
// Shared by an opening's puzzles (opening-puzzles.tsx) and Review's (review-puzzles.tsx).
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { PuzzleView } from "@/components/puzzles/puzzle-view";
import type { LoadedPuzzle } from "@/lib/opening-puzzles";
import { cn } from "@/lib/utils";

export function PuzzleRun({
    title,
    items,
    mixed = false,
    restarted = false,
    finish,
}: {
    title: string;
    items: LoadedPuzzle[];
    // Puzzles from several openings: each one says which it's from.
    mixed?: boolean;
    // Started by a button that is now gone, so the focus goes to the first puzzle's heading.
    restarted?: boolean;
    finish: (cleanCount: number) => ReactNode;
}) {
    const [index, setIndex] = useState(0);
    const [cleanCount, setCleanCount] = useState(0);
    const counter = useRef<HTMLParagraphElement>(null);
    const current = items[index];

    // "Next puzzle" goes away with its puzzle, so the focus moves on to the new one's heading.
    useEffect(() => {
        if (index > 0 || restarted) counter.current?.focus();
    }, [index, restarted]);

    if (!current) {
        return (
            <>
                <PuzzleHeading title={title} />
                {finish(cleanCount)}
            </>
        );
    }
    const { puzzle, openingName } = current;
    return (
        <>
            <PuzzleHeading
                title={title}
                subtitle={`Puzzle ${index + 1} of ${items.length}, ${puzzle.level}${
                    mixed ? `, from the ${openingName}` : ""
                }`}
                stacked={mixed}
                subtitleRef={counter}
            />
            <PuzzleView
                key={puzzle.id}
                puzzle={puzzle}
                next={{
                    label: index === items.length - 1 ? "Finish" : "Next puzzle",
                    onClick: () => setIndex((i) => i + 1),
                }}
                onSolved={(clean) => clean && setCleanCount((n) => n + 1)}
            />
        </>
    );
}

// `stacked`: on phones a longer subtitle gets a line of its own.
export function PuzzleHeading({
    title,
    subtitle,
    stacked = false,
    subtitleRef,
}: {
    title: string;
    subtitle?: string;
    stacked?: boolean;
    subtitleRef?: Ref<HTMLParagraphElement>;
}) {
    return (
        <div
            className={cn(
                "mb-3 sm:mb-6 lg:mt-3",
                stacked
                    ? "sm:flex sm:flex-wrap sm:items-baseline sm:gap-x-3"
                    : "flex flex-wrap items-baseline gap-x-3",
            )}
        >
            <h1 className="font-display text-2xl leading-tight sm:text-4xl">{title}</h1>
            <p
                ref={subtitleRef}
                tabIndex={-1}
                className="text-sm tabular-nums text-muted-foreground outline-none sm:text-base"
            >
                {/* Holds its line while the puzzles load. */}
                {subtitle ?? "\u00a0"}
            </p>
        </div>
    );
}

// The end of a run, or why there is nothing to play. `focus` after a run, where the button that
// led here is gone.
export function PuzzleNotice({
    title,
    lines,
    focus = false,
    children,
}: {
    title: string;
    lines: (string | null)[];
    focus?: boolean;
    children: ReactNode; // the buttons
}) {
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (focus) heading.current?.focus();
    }, [focus]);
    return (
        <section className="mt-6 max-w-xl animate-fade-in border-l-2 border-primary pl-6">
            <h2
                ref={heading}
                tabIndex={-1}
                className="font-display text-3xl leading-tight outline-none sm:text-4xl"
            >
                {title}
            </h2>
            {lines.map(
                (line) =>
                    line && (
                        <p key={line} className="mt-2 leading-relaxed text-muted-foreground">
                            {line}
                        </p>
                    ),
            )}
            <div className="mt-6 flex flex-wrap gap-2">{children}</div>
        </section>
    );
}

// "7 of 10 solved cleanly", the finish screen's title.
export function runTitle(clean: number, total: number): string {
    if (total === 0) return "Nothing to play right now";
    if (clean < total) return `${clean} of ${total} solved cleanly`;
    return total === 1 ? "Solved cleanly" : `All ${total} solved cleanly`;
}
