"use client";

// The openings, shelved the way a repertoire is built: one for White, one against 1.e4,
// one against 1.d4. Two segmented controls narrow the list by side and level. Each option
// shows how many openings it would leave, and the choice is kept in the URL (?side=&level=)
// so it survives Back and can be shared.
import { useEffect, useState } from "react";
import { OpeningRow } from "@/components/openings/opening-row";
import { RepertoirePanel } from "@/components/openings/repertoire-panel";
import { repertoireSlugs, useProgress } from "@/lib/progress";
import type { OpeningSummary } from "@/lib/summaries";
import { cn } from "@/lib/utils";

type Shelf = { id: string; title: string; items: OpeningSummary[] };
type Level = "all" | "beginner" | "intermediate";
type Side = "all" | "white" | "black";

const SIDES: readonly Side[] = ["all", "white", "black"];
const LEVELS: readonly Level[] = ["all", "beginner", "intermediate"];

const BLURB: Record<string, string> = {
    white: "Pick one to open with.",
    e4: "Pick one to answer 1.e4.",
    d4: "Pick one to answer 1.d4.",
};

const sideOk = (o: OpeningSummary, side: Side) => side === "all" || o.side === side;
const levelOk = (o: OpeningSummary, level: Level) => level === "all" || o.level === level;

export function Repertoire({ shelves }: { shelves: Shelf[] }) {
    const [side, setSide] = useState<Side>("all");
    const [level, setLevel] = useState<Level>("all");
    const [mine, setMine] = useState(false); // only the learner's starred openings
    const all = shelves.flatMap((s) => s.items);
    const starred = new Set(repertoireSlugs(useProgress()));

    // Read the filters from the URL after mount (the page itself is static).
    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        const s = q.get("side") as Side | null;
        const l = q.get("level") as Level | null;
        if (s && SIDES.includes(s)) setSide(s);
        if (l && LEVELS.includes(l)) setLevel(l);
        if (q.get("mine") === "1") setMine(true);
    }, []);

    function update(next: { side?: Side; level?: Level; mine?: boolean }) {
        const s = next.side ?? side;
        const l = next.level ?? level;
        const m = next.mine ?? mine;
        setSide(s);
        setLevel(l);
        setMine(m);
        const q = new URLSearchParams();
        if (m) q.set("mine", "1");
        if (s !== "all") q.set("side", s);
        if (l !== "all") q.set("level", l);
        const search = q.toString();
        window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
    }

    const mineOk = (o: OpeningSummary, m: boolean) => !m || starred.has(o.slug);
    const count = (s: Side, l: Level, m = mine) =>
        all.filter((o) => sideOk(o, s) && levelOk(o, l) && mineOk(o, m)).length;
    const shown = count(side, level);
    const filtered = side !== "all" || level !== "all" || mine;
    // The White shelf holds White's openings; the other two are Black's replies.
    const visibleShelves = shelves.filter(
        (shelf) => side === "all" || (shelf.id === "white") === (side === "white"),
    );

    return (
        <>
            <RepertoirePanel shelves={shelves} />
            <div className="mt-8 grid gap-x-5 gap-y-3 sm:grid-cols-[auto_1fr] sm:items-center">
                <Segmented
                    name="mine"
                    label="Show"
                    value={mine ? "mine" : "all"}
                    onChange={(v) => update({ mine: v === "mine" })}
                    options={[
                        { value: "all", text: "All openings", count: count(side, level, false) },
                        { value: "mine", text: "My repertoire", count: count(side, level, true) },
                    ]}
                />
                <Segmented
                    name="side"
                    label="Play as"
                    value={side}
                    onChange={(v) => update({ side: v })}
                    options={[
                        { value: "all", text: "Either side", count: count("all", level) },
                        {
                            value: "white",
                            text: "White",
                            count: count("white", level),
                            mark: <SideDot side="white" />,
                        },
                        {
                            value: "black",
                            text: "Black",
                            count: count("black", level),
                            mark: <SideDot side="black" />,
                        },
                    ]}
                />
                <Segmented
                    name="level"
                    label="Level"
                    value={level}
                    onChange={(v) => update({ level: v })}
                    options={[
                        { value: "all", text: "Any level", count: count(side, "all") },
                        { value: "beginner", text: "Beginner", count: count(side, "beginner") },
                        {
                            value: "intermediate",
                            text: "Intermediate",
                            count: count(side, "intermediate"),
                        },
                    ]}
                />
            </div>

            <p className="mt-5 flex min-h-8 flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                <span aria-live="polite">
                    {filtered
                        ? `Showing ${shown} of ${all.length} openings.`
                        : `${all.length} openings.`}
                </span>
                {filtered && (
                    <button
                        type="button"
                        onClick={() => update({ side: "all", level: "all", mine: false })}
                        className="rounded px-1 text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        Clear filters
                    </button>
                )}
            </p>

            {visibleShelves.map((shelf) => {
                const items = shelf.items.filter((o) => levelOk(o, level) && mineOk(o, mine));
                return (
                    <section key={shelf.id} className="mt-10" aria-labelledby={`shelf-${shelf.id}`}>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border pb-3">
                            <h2 id={`shelf-${shelf.id}`} className="font-display text-3xl">
                                {shelf.title}
                            </h2>
                            <p className="text-sm text-muted-foreground">{BLURB[shelf.id]}</p>
                        </div>
                        {items.length > 0 ? (
                            <ul className="mt-2 divide-y divide-border/60">
                                {items.map((o) => (
                                    <li key={o.slug}>
                                        <OpeningRow opening={o} />
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="mt-4 text-muted-foreground">
                                {mine
                                    ? "You haven't starred an opening here yet."
                                    : `No ${level} openings here yet.`}{" "}
                                <button
                                    type="button"
                                    onClick={() =>
                                        mine ? update({ mine: false }) : update({ level: "all" })
                                    }
                                    className="rounded text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    {mine ? "Show all openings" : "Show every level"}
                                </button>
                            </p>
                        )}
                    </section>
                );
            })}
        </>
    );
}

// A row of radio buttons drawn as one segmented control. Native radios give arrow-key
// movement between options and announce "1 of 3, selected" to screen readers.
function Segmented<T extends string>({
    name,
    label,
    value,
    options,
    onChange,
}: {
    name: string;
    label: string;
    value: T;
    options: { value: T; text: string; count: number; mark?: React.ReactNode }[];
    onChange: (v: T) => void;
}) {
    const id = `filter-${name}`;
    return (
        <>
            <span id={id} className="text-sm text-muted-foreground">
                {label}
            </span>
            <div
                role="radiogroup"
                aria-labelledby={id}
                className="inline-flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg border border-border bg-card p-0.5"
            >
                {options.map((o) => {
                    const checked = o.value === value;
                    const empty = o.count === 0 && !checked;
                    return (
                        <label
                            key={o.value}
                            className={cn(
                                "flex cursor-pointer select-none items-center gap-1.5 rounded-md px-2 py-1.5 text-sm transition-colors sm:gap-2 sm:px-3",
                                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                                checked
                                    ? "bg-primary text-primary-foreground"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                                empty && "cursor-not-allowed opacity-50 hover:bg-transparent",
                            )}
                        >
                            <input
                                type="radio"
                                name={name}
                                value={o.value}
                                checked={checked}
                                disabled={empty}
                                onChange={() => onChange(o.value)}
                                className="sr-only"
                            />
                            {o.mark}
                            {o.text}
                            <span
                                className={cn(
                                    "tabular-nums",
                                    checked ? "text-primary-foreground/80" : "opacity-70",
                                )}
                            >
                                {o.count}
                            </span>
                        </label>
                    );
                })}
            </div>
        </>
    );
}

// The side's own colour as a small disc, the same in every theme, since it carries meaning.
function SideDot({ side }: { side: "white" | "black" }) {
    return (
        <span
            aria-hidden
            className={cn(
                "size-2.5 rounded-full border",
                side === "white"
                    ? "border-neutral-400 bg-white"
                    : "border-neutral-500 bg-neutral-900",
            )}
        />
    );
}
