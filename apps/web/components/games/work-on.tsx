"use client";

// "What to work on" (Your games): what the newest RECENT_GAMES games say, opening by opening. In
// the side column (lg) every opening is listed; below lg only the most useful sentence shows,
// until "Show all".
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { count, moveNo, Numbered } from "@/components/games/game-text";
import {
    RECENT,
    type Hole,
    type OpeningInsight,
    type OpponentExit,
    type Summary,
} from "@/lib/game-insights";
import { cn } from "@/lib/utils";

export function WorkOn({ summary, onSee }: { summary: Summary; onSee: (slug: string) => void }) {
    const [open, setOpen] = useState(false); // below lg only
    const any = summary.openings.length > 0;
    return (
        <section aria-labelledby="work-on-heading">
            <div className="flex items-center justify-between gap-3">
                <h2 id="work-on-heading" className="font-display text-2xl">
                    What to work on
                </h2>
                {any && (
                    <Button
                        variant="ghost"
                        aria-expanded={open}
                        aria-controls="work-on-openings"
                        onClick={() => setOpen(!open)}
                        className="-my-1.5 -mr-3 px-3 text-muted-foreground max-sm:h-11 lg:hidden"
                    >
                        {open ? "Show less" : "Show all"}
                    </Button>
                )}
            </div>
            {any ? (
                <>
                    <p
                        className={cn(
                            "mt-0.5 max-w-[60ch] font-serif leading-normal sm:text-lg lg:hidden",
                            open && "hidden",
                        )}
                    >
                        <Lead openings={summary.openings} />
                    </p>
                    <div id="work-on-openings" className={cn(!open && "max-lg:hidden")}>
                        <ul className="card-group mt-3 divide-y divide-border border-y border-border">
                            {summary.openings.map((o) => (
                                <OpeningRow key={o.slug} insight={o} onSee={() => onSee(o.slug)} />
                            ))}
                        </ul>
                        {summary.outside > 0 && (
                            <p className="mt-3 text-sm text-muted-foreground">
                                {summary.outside === 1
                                    ? "1 game was in an opening Chesshouse doesn't teach yet."
                                    : `${summary.outside} games were in openings Chesshouse doesn't teach yet.`}
                            </p>
                        )}
                    </div>
                </>
            ) : (
                <p className="mt-2 max-w-xl leading-relaxed text-muted-foreground">
                    None of these games reached an opening you can learn here, on the side you
                    played.
                </p>
            )}
        </section>
    );
}

// The one sentence phones start with. The openings come most losses first, so it's the first
// move the learner keeps missing ("In the London System, play 5.c3 instead of 5.♗c4."), or else
// how the first opening is going.
function Lead({ openings }: { openings: OpeningInsight[] }) {
    const o = openings.find((x) => x.holes.length > 0);
    const hole = o?.holes[0];
    if (!o || !hole) return results(openings[0]!);
    return (
        <>
            In the {o.opening}, play{" "}
            <Numbered ply={hole.ply} san={hole.expectedSan} className="text-primary" /> instead of{" "}
            <Numbered ply={hole.ply} san={hole.playedSan} />.
        </>
    );
}

function OpeningRow({ insight: o, onSee }: { insight: OpeningInsight; onSee: () => void }) {
    // Does the results sentence cover every game in this opening? Then "of them" in the hole
    // sentence means the same games.
    const all = o.games <= RECENT;
    const hole = o.holes[0];
    const exits = o.opponentExits.slice(0, 2);
    return (
        <li className="py-4 max-sm:px-4">
            <h3 className="font-display text-xl leading-tight">
                <Link
                    href={`/openings/${o.slug}`}
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:underline focus-visible:underline sm:min-h-0"
                >
                    {o.opening}
                </Link>
            </h3>
            <p className="mt-1 max-w-[60ch] font-serif text-lg leading-[1.55]">
                {results(o)}
                {hole && (
                    <>
                        {" "}
                        <HoleSentence hole={hole} games={o.games} all={all} />
                    </>
                )}
            </p>
            {exits.map((x) => (
                <ExitLine key={`${x.lineKey}:${x.ply}:${x.playedSan}`} exit={x} />
            ))}
            <div className="mt-3 flex flex-wrap gap-2">
                {hole && (
                    <Button asChild size="sm" variant="secondary" className="max-sm:h-11">
                        <Link
                            href={`/openings/${hole.lineKey}/drill?from=${hole.ply}`}
                            aria-label={`Practise move ${moveNo(hole.ply)} of the ${o.opening}`}
                        >
                            Practise move {moveNo(hole.ply)}
                        </Link>
                    </Button>
                )}
                <Button size="sm" variant="ghost" onClick={onSee} className="max-sm:h-11">
                    {/* No count: this list is the newest RECENT_GAMES, the link opens them all. */}
                    See all your games<span className="sr-only"> in the {o.opening}</span>
                </Button>
            </div>
        </li>
    );
}

// "You've lost 8 of your last 10 games in the Caro-Kann Defense."
function results(o: OpeningInsight): string {
    const where = `in the ${o.opening}`;
    if (o.games > RECENT) {
        const { games, losses } = o.recent;
        return losses > 0
            ? `You've lost ${losses} of your last ${games} games ${where}.`
            : `You haven't lost any of your last ${games} games ${where}.`;
    }
    if (o.games === 1) {
        const what = o.wins ? "won" : o.draws ? "drew" : "lost";
        return `You ${what} your only game ${where}.`;
    }
    if (o.losses > 0) return `You've lost ${o.losses} of your ${o.games} games ${where}.`;
    if (o.draws === 0) return `You've won all ${o.games} of your games ${where}.`;
    if (o.wins === 0) return `You've drawn all ${o.games} of your games ${where}.`;
    return `You've won ${o.wins} and drawn ${o.draws} of your ${o.games} games ${where}.`;
}

// "In 6 of them you left the line at move 9: you played 9...h6, where the line plays 9...♘d7."
// `all`: the sentence before covered every game in the opening, not only the recent ones.
function HoleSentence({ hole, games, all }: { hole: Hole; games: number; all: boolean }) {
    const lead = !all
        ? `In ${hole.count} of your ${games} games in it`
        : games === 1
          ? "In it"
          : hole.count === 1
            ? "In one of them"
            : `In ${hole.count} of them`;
    return (
        <>
            {lead} you left the line at move {moveNo(hole.ply)}: you played{" "}
            <Numbered ply={hole.ply} san={hole.playedSan} />, where the line plays{" "}
            <Numbered ply={hole.ply} san={hole.expectedSan} className="text-primary" />.
        </>
    );
}

// "Your opponents left the line with 3.exd5 in 5 games." (A move one of our sidelines covers
// keeps the game in book, so an exit never has a sideline to point to.)
function ExitLine({ exit }: { exit: OpponentExit }) {
    return (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Your opponents left the line with <Numbered ply={exit.ply} san={exit.playedSan} /> in{" "}
            {count(exit.count, "game")}.
        </p>
    );
}
