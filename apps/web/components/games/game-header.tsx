"use client";

// The top of the game viewer, kept short so the board starts high: a row with the way back and
// the neighbouring games, one heading, one line of details, and the opening's name.
import { useMemo } from "react";
import Link from "next/link";
import { Numbered, resultWords, timeClassWord, withRating } from "@/components/games/game-text";
import type { Direction, StepState } from "@/components/games/use-neighbours";
import type { GameRecord } from "@/lib/chesscom";
import type { ReplayPly } from "@/lib/game-replay";
import { openingOf, type NameMap } from "@/lib/opening-names";

// "Back to your games", and with `steps` "Newer game" and "Older game".
export function TopBar({
    back,
    steps,
}: {
    back: string;
    steps?: { newer: StepState; older: StepState; press: (d: Direction) => void };
}) {
    return (
        <div className="flex items-center justify-between gap-4">
            <Link
                href={back}
                className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:min-h-0"
            >
                Back to your games
            </Link>
            {steps && (
                <nav aria-label="Other games" className="flex gap-4 sm:gap-6">
                    <StepButton state={steps.newer} onClick={() => steps.press("newer")}>
                        Newer game
                    </StepButton>
                    <StepButton state={steps.older} onClick={() => steps.press("older")}>
                        Older game
                    </StepButton>
                </nav>
            )}
        </div>
    );
}

// While it waits for a game in months not read yet, or that look-up failed, other words take the
// label's place, in its room. At the end it keeps the keyboard's focus (see soft-button.tsx).
function StepButton({
    state,
    onClick,
    children,
}: {
    state: StepState;
    onClick: () => void;
    children: string;
}) {
    const words = state === "waiting" ? "Loading…" : state === "failed" ? "Try again" : null;
    return (
        <button
            type="button"
            aria-disabled={state === "end" || undefined}
            aria-busy={state === "waiting" || undefined}
            aria-label={words ? `${children}: ${words}` : undefined}
            onClick={state === "end" ? undefined : onClick}
            className="relative min-h-11 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline aria-disabled:pointer-events-none aria-disabled:text-faint-foreground sm:min-h-0"
        >
            <span className={words ? "invisible" : undefined}>{children}</span>
            {words && (
                <span className="absolute inset-0 flex items-center justify-center whitespace-nowrap">
                    {words}
                </span>
            )}
        </button>
    );
}

// "Lost on time against opp (1250)", then "Blitz, 23 December 2026, with Black (1204). Lesson: …".
export function GameHeader({
    game: g,
    lesson,
}: {
    game: GameRecord;
    lesson: { name: string; slug: string } | null;
}) {
    const date = new Date(g.endTime).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
    });
    const when = g.timeClass === "other" ? date : `${timeClassWord(g.timeClass)}, ${date}`;
    return (
        <header className="sm:mt-2">
            <h1 className="font-display text-xl leading-tight break-words sm:text-3xl">
                {resultWords(g)} against {withRating(g.opponent.name, g.opponent.rating)}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground sm:mt-1">
                {when}, with {withRating(g.color === "white" ? "White" : "Black", g.me.rating)}.
                {lesson && (
                    <>
                        {" "}
                        <span className="whitespace-nowrap">
                            Lesson:{" "}
                            {/* A 44px target on phones that takes only its line's height. */}
                            <Link
                                href={`/openings/${lesson.slug}`}
                                className="inline-block max-w-[calc(100vw-6rem)] truncate align-bottom text-foreground underline-offset-4 hover:underline max-sm:-my-3 max-sm:py-3"
                            >
                                {lesson.name}
                            </Link>
                        </span>
                    </>
                )}
            </p>
        </header>
    );
}

// The Lichess name of the position on the board (the deepest named position up to it), and once
// the game has gone past its last named position, quieter: "Left the catalog after 7...♘f6".
// It always has one line, so stepping doesn't move the board; phones have room for the name only.
export function OpeningName({
    names,
    plies,
    pos,
}: {
    names: NameMap | null | undefined;
    plies: ReplayPly[];
    pos: number;
}) {
    const deepest = useMemo(() => (names ? openingOf(names, plies) : null), [names, plies]);
    const here = names && pos > 0 ? openingOf(names, plies, pos) : null;
    let body: React.ReactNode = "\u00a0";
    if (deepest && pos > deepest.ply) {
        const p = deepest.ply - 1;
        body = (
            <span className="text-faint-foreground">
                {deepest.name}
                <span className="max-sm:hidden">
                    . Left the catalog after <Numbered ply={p} san={plies[p]?.san ?? ""} />.
                </span>
            </span>
        );
    } else if (here) {
        body = here.name;
    }
    return (
        <p
            className="mt-0.5 line-clamp-1 min-h-5 text-sm leading-5 text-muted-foreground"
            title={deepest && pos > deepest.ply ? deepest.name : (here?.name ?? undefined)}
        >
            {body}
        </p>
    );
}

export function OpenLink({ url }: { url: string }) {
    // Only ever a link to Chess.com itself, whatever the cache holds.
    if (!/^https:\/\/(www\.)?chess\.com\//.test(url)) return null;
    return (
        <p className="mt-6">
            <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline sm:min-h-0"
            >
                Open on Chess.com
            </a>
        </p>
    );
}
