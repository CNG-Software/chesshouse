"use client";

// The learner's record: wins, draws and losses overall, as White and as Black, each a flat
// three-part bar with the numbers in words, then their best and worst openings (record() in
// lib/game-insights.ts). Every line is a button that narrows the games list to exactly the games
// it counts, and widens it again when pressed a second time.
import { thousands } from "@/components/games/game-text";
import {
    RECORD_MIN_GAMES,
    type Color,
    type GamesRecord,
    type OpeningRecord,
    type Tally,
} from "@/lib/game-insights";
import { cn } from "@/lib/utils";

// The filters a line stands for; none for the overall line.
export type RecordFilter = { color?: Color; opening?: string };

// What is known about the best and worst openings. Until they are "ready", a sentence takes their
// space: the games are loading or being named, or the names couldn't be loaded ("none").
export type OpeningsState = "loading" | "naming" | "ready" | "none";

const WAITING: Record<OpeningsState, string> = {
    loading: "Your best and worst openings appear here once every game is loaded.",
    naming: "Finding your best and worst openings…",
    ready: `No best or worst opening yet. It takes two openings with at least ${RECORD_MIN_GAMES} games each and different scores.`,
    none: "Couldn't load the opening names, so your best and worst openings can't be shown.",
};

export function RecordPanel({
    record,
    openings,
    partial,
    isOn,
    onPick,
}: {
    record: GamesRecord;
    openings: OpeningsState;
    partial: boolean; // the load failed: these are only the games saved on this device
    isOn: (f: RecordFilter) => boolean;
    onPick: (f: RecordFilter) => void;
}) {
    const { best, worst } = record;
    return (
        <section aria-labelledby="record-heading" className="relative">
            <h2 id="record-heading" className="font-display text-2xl max-lg:sr-only">
                Your record
            </h2>
            {/* Below lg White and Black share a row, and every opening keeps to one line, so the
                games start higher. */}
            <ul className="card-group divide-y divide-border border-y border-border max-lg:grid max-lg:grid-cols-2 lg:mt-3">
                <TallyLine
                    label="Overall"
                    tally={record.all}
                    on={isOn({})}
                    pick={() => onPick({})}
                    className="max-lg:col-span-2"
                />
                <TallyLine
                    label="As White"
                    tally={record.white}
                    on={isOn({ color: "white" })}
                    half
                    pick={() => onPick({ color: "white" })}
                    className="max-lg:border-r sm:max-lg:pr-6"
                />
                <TallyLine
                    label="As Black"
                    tally={record.black}
                    on={isOn({ color: "black" })}
                    half
                    pick={() => onPick({ color: "black" })}
                    className="sm:max-lg:pl-6"
                />
                {openings === "ready" && best && worst ? (
                    <>
                        <OpeningLine label="Best" opening={best} isOn={isOn} onPick={onPick} />
                        <OpeningLine label="Worst" opening={worst} isOn={isOn} onPick={onPick} />
                    </>
                ) : (
                    // As tall as the two lines it holds the place of (min-h-11 each, min-h-14 from
                    // lg, and the hairline between them).
                    <li className="flex min-h-[calc(5.5rem+1px)] items-center text-sm leading-relaxed text-muted-foreground max-lg:col-span-2 max-sm:px-4 lg:min-h-[calc(7rem+1px)]">
                        {WAITING[openings]}
                    </li>
                )}
            </ul>
            {/* In the gap below, so nothing moves when it appears. */}
            {partial && (
                <p className="absolute top-full left-0 text-xs whitespace-nowrap text-muted-foreground sm:mt-1">
                    Your record, from the games saved on this device.
                </p>
            )}
        </section>
    );
}

const LINE =
    "press relative block w-full text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-sm:px-4 sm:-mx-3 sm:w-[calc(100%+1.5rem)] sm:rounded-md sm:px-3";

// `half`: one colour's line, half a row below lg, where phones show the numbers short ("288 W,
// 217 D, 228 L", in full for screen readers). It is tinted while pressed; the overall line narrows
// nothing, so it never is.
function TallyLine({
    label,
    tally: t,
    on,
    half = false,
    pick,
    className,
}: {
    label: string;
    tally: Tally;
    on: boolean;
    half?: boolean;
    pick: () => void;
    className?: string;
}) {
    return (
        <li className={className}>
            <button
                type="button"
                aria-pressed={on}
                onClick={pick}
                className={cn(LINE, "min-h-11 py-2 sm:py-2.5", on && half && "bg-muted")}
            >
                <span
                    className={cn(
                        "flex flex-wrap items-baseline justify-between gap-x-3",
                        half && "max-sm:flex-col",
                    )}
                >
                    <span className="font-medium">{label}</span>{" "}
                    <span
                        className={cn(
                            "text-muted-foreground tabular-nums",
                            half && t.games > 0 && "max-sm:sr-only",
                        )}
                    >
                        {t.games === 0 ? "No games" : tallyWords(t)}
                    </span>
                    {half && t.games > 0 && (
                        <span
                            aria-hidden
                            className="text-xs text-muted-foreground tabular-nums sm:hidden"
                        >
                            {thousands(t.wins)} W, {thousands(t.draws)} D, {thousands(t.losses)} L
                        </span>
                    )}
                </span>
                <Bar tally={t} />
            </button>
        </li>
    );
}

// Wins, draws and losses as shares of one bar, in the order the words give them.
function Bar({ tally: t }: { tally: Tally }) {
    const parts = [
        { n: t.wins, color: "bg-success" },
        { n: t.draws, color: "bg-faint-foreground" },
        { n: t.losses, color: "bg-destructive" },
    ].filter((p) => p.n > 0);
    return (
        <span
            aria-hidden
            className={cn(
                "mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full",
                parts.length === 0 && "bg-secondary",
            )}
        >
            {parts.map((p) => (
                <span
                    key={p.color}
                    className={cn("min-w-0.5 basis-0", p.color)}
                    style={{ flexGrow: p.n }}
                />
            ))}
        </span>
    );
}

// "Best: Caro-Kann Defense as Black, 14 of 20 points". One line below lg, without "points" (screen
// readers still hear it), where only the opening's name is cut when it doesn't fit.
function OpeningLine({
    label,
    opening: o,
    isOn,
    onPick,
}: {
    label: string;
    opening: OpeningRecord;
    isOn: (f: RecordFilter) => boolean;
    onPick: (f: RecordFilter) => void;
}) {
    const filter: RecordFilter = { color: o.color, opening: o.family };
    const on = isOn(filter);
    return (
        <li className="max-lg:col-span-2">
            <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(filter)}
                className={cn(LINE, "min-h-11 py-2 lg:min-h-14", on && "bg-muted")}
            >
                <span className="max-lg:flex max-lg:whitespace-nowrap">
                    <span className="text-muted-foreground max-lg:mr-1">{label}:</span>{" "}
                    <span className="min-w-0 font-medium max-lg:truncate">{o.family}</span>{" "}
                    <span className="font-medium max-lg:ml-1">
                        as {o.color === "white" ? "White" : "Black"}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                        ,{" "}
                        <span className="whitespace-nowrap">
                            {points(o)} of {thousands(o.games)}
                            <span className="max-lg:sr-only"> points</span>
                        </span>
                    </span>
                </span>
            </button>
        </li>
    );
}

// "812 wins, 1 draw, 568 losses"
const tallyWords = (t: Tally) =>
    [
        `${thousands(t.wins)} ${t.wins === 1 ? "win" : "wins"}`,
        `${thousands(t.draws)} ${t.draws === 1 ? "draw" : "draws"}`,
        `${thousands(t.losses)} ${t.losses === 1 ? "loss" : "losses"}`,
    ].join(", ");

// A win is a point and a draw half of one: "14", "14½", "½".
function points(t: Tally): string {
    const whole = t.wins + Math.floor(t.draws / 2);
    if (t.draws % 2 === 0) return thousands(whole);
    return whole === 0 ? "½" : `${thousands(whole)}½`;
}
