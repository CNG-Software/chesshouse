"use client";

// What the game viewer says about the position on the board: the move that led to it, and one
// short passage. That passage is, first come first served: the question after "Next mistake"
// (never the answer), the story of the move that left our line, the last move's verdict with what
// was better than a mistake or blunder, or how the game went against our lines. The passage always
// has room for two lines, so stepping through a game moves nothing below it.
import Link from "next/link";
import { Move } from "@/components/figurine";
import { moveNo, Numbered } from "@/components/games/game-text";
import {
    GLYPH,
    playedBy,
    VERDICT_WORD,
    type Judgement,
    type Slip,
} from "@/components/games/judgements";
import { Button } from "@/components/ui/button";
import type { Color, GameVerdict } from "@/lib/game-insights";
import type { ReplayPly } from "@/lib/game-replay";
import type { Verdict } from "@/lib/move-verdict";
import { cn } from "@/lib/utils";

const A_SLIP: Record<Slip, string> = {
    inaccuracy: "an inaccuracy",
    mistake: "a mistake",
    blunder: "a blunder",
};

export function PositionNote({
    pos,
    plies,
    side,
    v,
    exit,
    just,
    asking,
}: {
    pos: number;
    plies: ReplayPly[];
    side: Color;
    v: GameVerdict | null; // the game against our lines; null when the book couldn't be read
    exit: number | null;
    just: Judgement | null; // the verdict on the move just played
    asking: Slip | null; // reached by a mistake button: what the learner's next move was
}) {
    const last = pos > 0 ? plies[pos - 1]! : null;
    const mine = pos > 0 && playedBy(pos - 1, side);
    const glyph = just ? GLYPH[just.verdict] : undefined;
    const atExit = exit !== null && (pos === exit || pos === exit + 1);
    const practise = atExit && !asking && v?.leftBy === "you" ? v.lineKey : undefined;

    const judged = just && <Judged verdict={just.verdict} mine={mine} />;

    return (
        <section aria-live="polite" aria-label="This position">
            <div className="flex items-center justify-between gap-3">
                <p className="font-display text-3xl leading-9 whitespace-nowrap">
                    {last ? (
                        <>
                            <span className="mr-2 text-muted-foreground">
                                {moveNo(pos - 1)}.{pos % 2 === 0 ? ".." : ""}
                            </span>
                            <Move san={last.san} className={mine ? "text-primary" : undefined} />
                            {glyph && <span aria-hidden>{glyph}</span>}
                        </>
                    ) : (
                        <span className="text-muted-foreground">The starting position</span>
                    )}
                </p>
                {practise && exit !== null && (
                    // 44px on phones, in the heading's 36.
                    <Button asChild className="max-sm:-my-1 max-sm:h-11">
                        <Link href={`/openings/${practise}/drill?from=${exit}`}>
                            Practise move {moveNo(exit)}
                        </Link>
                    </Button>
                )}
            </div>
            <div className="mt-1.5 min-h-12">
                {asking ? (
                    <Passage key={`ask-${pos}`}>
                        You played <Numbered ply={pos} san={plies[pos]?.san ?? ""} /> here,{" "}
                        {A_SLIP[asking]}. What would you play instead?
                    </Passage>
                ) : atExit && v ? (
                    <Passage key={`exit-${pos}`} quiet={v.leftBy === "opponent"}>
                        {/* Before the exit, the last move was in the line: nothing to judge. */}
                        {pos > exit && (mine || !just?.better) && judged}
                        <ExitStory
                            v={v}
                            ply={exit}
                            better={pos > exit ? just?.better : undefined}
                        />
                    </Passage>
                ) : just ? (
                    <Passage key={`move-${pos}`} quiet={!mine}>
                        {judged}
                        {just.better && <Better ply={pos - 1} better={just.better} mine={mine} />}
                    </Passage>
                ) : v ? (
                    <p className="text-sm leading-6 text-muted-foreground">
                        {!v.lineKey ? (
                            "This game doesn't follow one of our lines."
                        ) : exit === null ? (
                            "This game never left the line."
                        ) : pos > exit ? (
                            <>
                                The game left the line at{" "}
                                <Numbered ply={exit} san={v.played ?? ""} />.
                            </>
                        ) : (
                            "This game followed one of our lines."
                        )}
                    </p>
                ) : null}
            </div>
        </section>
    );
}

// "Blunder." or, quieter, "Your opponent's move: book.", at the start of the passage.
function Judged({ verdict, mine }: { verdict: Verdict; mine: boolean }) {
    const bad = verdict === "mistake" || verdict === "blunder";
    return (
        <span
            className={cn(
                "mr-1 font-sans text-sm font-medium",
                !mine
                    ? "text-faint-foreground"
                    : bad
                      ? "text-destructive"
                      : "text-muted-foreground",
            )}
        >
            {mine
                ? `${VERDICT_WORD[verdict]}.`
                : `Your opponent's move: ${VERDICT_WORD[verdict].toLowerCase()}.`}{" "}
        </span>
    );
}

function Passage({ quiet = false, children }: { quiet?: boolean; children: React.ReactNode }) {
    return (
        <p
            className={cn(
                "max-w-[60ch] animate-fade-in font-serif text-lg leading-6",
                quiet && "text-muted-foreground",
            )}
        >
            {children}
        </p>
    );
}

// The move that left the line. On the position after it (when `better` may be known) the move
// itself is the heading, so a verdict takes the place of naming it again.
function ExitStory({
    v,
    ply,
    better,
}: {
    v: GameVerdict;
    ply: number;
    better: Judgement["better"];
}) {
    const mine = v.leftBy === "you";
    const tail = better && (
        <>
            {" "}
            <Better ply={ply} better={better} mine={mine} />
        </>
    );
    if (!mine) {
        return better ? (
            <>Your opponent left the book here.{tail}</>
        ) : (
            <>
                Your opponent left the book here with <Numbered ply={ply} san={v.played ?? ""} />.
            </>
        );
    }
    return (
        <>
            {!better && (
                <>
                    Here you played <Numbered ply={ply} san={v.played ?? ""} />.{" "}
                </>
            )}
            The line plays <Numbered ply={ply} san={v.expected ?? ""} className="text-primary" />.
            {tail}
        </>
    );
}

// "Better was 9...♘f6 (+0.2 instead of −1.1)."
function Better({
    ply,
    better,
    mine,
}: {
    ply: number;
    better: NonNullable<Judgement["better"]>;
    mine: boolean;
}) {
    return (
        <>
            Better was{" "}
            <Numbered ply={ply} san={better.san} className={mine ? "text-primary" : undefined} /> (
            {better.best} instead of {better.played}).
        </>
    );
}
