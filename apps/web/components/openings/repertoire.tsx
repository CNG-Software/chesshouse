"use client";

// The openings, shelved the way a repertoire is built: one for White, one against 1.e4,
// one against 1.d4. A sticky toolbar (search plus filter chips) narrows the list by name,
// side, level and the learner's stars. Each option shows how many openings it would leave. Each
// shelf shows its first PAGE matches, then "Show more" reveals the next batch in place (the rows
// past it are rendered hidden, so every opening link stays in the static HTML). The choice is
// kept in the URL (?q=&mine=&side=&level=&shown=) so it survives Back and can be shared; any
// filter change folds the shelves back to their first batch.
import { useEffect, useRef, useState } from "react";
import { Search, Star, X } from "lucide-react";
import { OpeningRow } from "@/components/openings/opening-row";
import { RepertoirePanel } from "@/components/openings/repertoire-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { repertoireSlugs, useProgress } from "@/lib/progress";
import type { OpeningSummary } from "@/lib/summaries";
import { cn } from "@/lib/utils";

type Shelf = { id: string; title: string; items: OpeningSummary[] };
type Level = "all" | "beginner" | "intermediate";
type Side = "all" | "white" | "black";

const SIDES: readonly Side[] = ["all", "white", "black"];
const LEVELS: readonly Level[] = ["all", "beginner", "intermediate"];
const PAGE = 6; // openings per shelf before "Show more"
// Shelf id -> how many matches it shows, only for shelves opened past the first batch.
type Shown = Record<string, number>;

const BLURB: Record<string, string> = {
    white: "Pick one to open with.",
    e4: "Pick one to answer 1.e4.",
    d4: "Pick one to answer 1.d4.",
};

const sideOk = (o: OpeningSummary, side: Side) => side === "all" || o.side === side;
const levelOk = (o: OpeningSummary, level: Level) => level === "all" || o.level === level;
// Case- and accent-insensitive, so "grunfeld" finds the Grünfeld and "reti" the Réti.
const fold = (s: string) =>
    s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
const queryOk = (o: OpeningSummary, q: string) =>
    !q ||
    [o.name, ...o.lines.flatMap((l) => [l.name, l.catalogName])].some((t) =>
        fold(t).includes(fold(q.trim())),
    );

export function Repertoire({ shelves }: { shelves: Shelf[] }) {
    const [side, setSide] = useState<Side>("all");
    const [level, setLevel] = useState<Level>("all");
    const [mine, setMine] = useState(false); // only the learner's starred openings
    const [query, setQuery] = useState("");
    const [shown, setShown] = useState<Shown>({});
    const [stuck, setStuck] = useState(false); // the toolbar is pinned under the header
    const list = useRef<HTMLDivElement>(null);
    const focusSlug = useRef<string | null>(null); // the first row a "Show more" revealed
    const sentinel = useRef<HTMLDivElement>(null);
    const searchBox = useRef<HTMLInputElement>(null);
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
        setQuery(q.get("q") ?? "");
        // ?shown=white:12,d4:18. Unknown shelves and junk are ignored; counts round up to a
        // whole batch.
        const ids = new Set(shelves.map((sh) => sh.id));
        const open: Shown = {};
        for (const part of (q.get("shown") ?? "").split(",")) {
            const [id, n] = part.split(":");
            const count = Number(n);
            if (id && ids.has(id) && Number.isInteger(count) && count > PAGE)
                open[id] = Math.ceil(count / PAGE) * PAGE;
        }
        setShown(open);
        // Read once, after mount: the shelves never change on this static page.
    }, []);

    // After "Show more", move focus to the first newly revealed opening.
    useEffect(() => {
        const slug = focusSlug.current;
        if (!slug) return;
        focusSlug.current = null;
        list.current?.querySelector<HTMLElement>(`[data-slug="${slug}"] a`)?.focus();
    }, [shown]);

    // The toolbar gets its bottom border only once it is stuck under the header.
    useEffect(() => {
        const el = sentinel.current;
        if (!el) return;
        // The header's real height: 64px plus the status bar inset in the installed app.
        const top = document.querySelector("header")?.offsetHeight ?? 64;
        const io = new IntersectionObserver(([e]) => setStuck(!e!.isIntersecting), {
            rootMargin: `-${top}px 0px 0px 0px`,
        });
        io.observe(el);
        return () => io.disconnect();
    }, []);

    // "/" jumps to the search box, unless the learner is already typing somewhere.
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            const t = e.target as HTMLElement | null;
            const typing = t?.closest("input, textarea, select, [contenteditable='true']");
            if (e.key !== "/" || typing || e.metaKey || e.ctrlKey || e.altKey) return;
            e.preventDefault();
            searchBox.current?.focus();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    function update(next: {
        side?: Side;
        level?: Level;
        mine?: boolean;
        query?: string;
        shown?: Shown;
    }) {
        const s = next.side ?? side;
        const l = next.level ?? level;
        const m = next.mine ?? mine;
        const text = next.query ?? query;
        // A filter change folds every shelf back to its first batch.
        const open = next.shown ?? {};
        setSide(s);
        setLevel(l);
        setMine(m);
        setQuery(text);
        setShown(open);
        const q = new URLSearchParams();
        if (text.trim()) q.set("q", text.trim());
        if (m) q.set("mine", "1");
        if (s !== "all") q.set("side", s);
        if (l !== "all") q.set("level", l);
        const opened = Object.entries(open)
            .filter(([, n]) => n > PAGE)
            .map(([id, n]) => `${id}:${n}`);
        if (opened.length) q.set("shown", opened.join(","));
        // ":" and "," are legal in a query string; leaving them unescaped keeps ?shown=white:12
        // readable. URLSearchParams decodes either form.
        const search = q.toString().replace(/%3A/g, ":").replace(/%2C/g, ",");
        window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
    }

    const mineOk = (o: OpeningSummary, m: boolean) => !m || starred.has(o.slug);
    const count = (s: Side, l: Level, m = mine) =>
        all.filter((o) => sideOk(o, s) && levelOk(o, l) && mineOk(o, m) && queryOk(o, query))
            .length;
    const matches = count(side, level);
    const filtered = side !== "all" || level !== "all" || mine || query.trim() !== "";
    // The White shelf holds White's openings; the other two are Black's replies.
    const visibleShelves = shelves.filter(
        (shelf) => side === "all" || (shelf.id === "white") === (side === "white"),
    );

    return (
        <>
            <RepertoirePanel shelves={shelves} />
            {/* Sentinel: when it scrolls out of view, the toolbar below is stuck under the header. */}
            <div ref={sentinel} className="mt-8 h-px" aria-hidden />
            <div
                className={cn(
                    // Pinned from sm up; on phones it would take too much of the screen.
                    "-mx-4 flex flex-wrap items-center gap-2 bg-background/80 px-4 py-3 backdrop-blur sm:sticky sm:top-[calc(4rem+env(safe-area-inset-top))] sm:z-30",
                    "border-b border-transparent transition-colors",
                    stuck && "sm:border-border",
                )}
            >
                <label className="relative block w-full lg:w-auto lg:min-w-64 lg:flex-1">
                    <span className="sr-only">Find an opening</span>
                    <Search
                        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden
                    />
                    <Input
                        ref={searchBox}
                        type="search"
                        value={query}
                        onChange={(e) => update({ query: e.target.value })}
                        placeholder="Find an opening or line"
                        className="peer h-9 pl-9 pr-9 max-sm:h-11 [&::-webkit-search-cancel-button]:hidden"
                    />
                    {query ? (
                        <button
                            type="button"
                            onClick={() => update({ query: "" })}
                            aria-label="Clear search"
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <X className="size-4" aria-hidden />
                        </button>
                    ) : (
                        <kbd
                            aria-hidden
                            className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1.5 font-sans text-xs leading-5 text-muted-foreground peer-focus:hidden sm:block [@media(pointer:coarse)]:hidden"
                        >
                            /
                        </kbd>
                    )}
                </label>
                {/* On phones the chips stay on one row that scrolls sideways. */}
                <div className="-mx-4 flex max-w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 [scrollbar-width:none] max-sm:snap-x max-sm:scroll-px-4 sm:mx-0 sm:max-w-full sm:flex-wrap sm:overflow-visible sm:px-0">
                    <ChipGroup label="Play as">
                        {(["white", "black"] as const).map((s) => (
                            <FilterChip
                                key={s}
                                pressed={side === s}
                                count={count(s, level)}
                                onClick={() => update({ side: side === s ? "all" : s })}
                            >
                                <SidePiece side={s} />
                                {s === "white" ? "White" : "Black"}
                            </FilterChip>
                        ))}
                    </ChipGroup>
                    <ChipGroup label="Level">
                        {(["beginner", "intermediate"] as const).map((l) => (
                            <FilterChip
                                key={l}
                                pressed={level === l}
                                count={count(side, l)}
                                onClick={() => update({ level: level === l ? "all" : l })}
                            >
                                {l === "beginner" ? "Beginner" : "Intermediate"}
                            </FilterChip>
                        ))}
                    </ChipGroup>
                    <ChipGroup label="Show">
                        <FilterChip
                            pressed={mine}
                            count={count(side, level, true)}
                            onClick={() => update({ mine: !mine })}
                        >
                            <Star aria-hidden className={cn("size-3.5", mine && "fill-current")} />
                            My repertoire
                        </FilterChip>
                    </ChipGroup>
                </div>
            </div>

            <p className="mt-2 flex min-h-8 flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                <span aria-live="polite">
                    {filtered
                        ? `Showing ${matches} of ${all.length} openings.`
                        : `${all.length} openings.`}
                </span>
                {filtered && (
                    <button
                        type="button"
                        onClick={() =>
                            update({ side: "all", level: "all", mine: false, query: "" })
                        }
                        className="rounded px-1 text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        Clear filters
                    </button>
                )}
            </p>

            <div ref={list}>
                {visibleShelves.map((shelf) => {
                    const items = shelf.items.filter(
                        (o) => levelOk(o, level) && mineOk(o, mine) && queryOk(o, query),
                    );
                    // While searching, shelves without a match are left out.
                    if (query.trim() && items.length === 0) return null;
                    const limit = shown[shelf.id] ?? PAGE;
                    const left = items.length - limit;
                    return (
                        <section
                            key={shelf.id}
                            className="mt-10"
                            aria-labelledby={`shelf-${shelf.id}`}
                        >
                            <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border pb-3 max-sm:border-b-0 max-sm:px-1 max-sm:pb-0">
                                <h2 id={`shelf-${shelf.id}`} className="font-display text-3xl">
                                    {shelf.title}
                                </h2>
                                <p className="text-sm text-muted-foreground">{BLURB[shelf.id]}</p>
                            </div>
                            {items.length > 0 ? (
                                <>
                                    <ul className="card-group mt-2 divide-y divide-border max-sm:mt-3 max-sm:[&>:has(+[hidden])]:border-b-0">
                                        {items.map((o, i) => (
                                            <li key={o.slug} data-slug={o.slug} hidden={i >= limit}>
                                                <OpeningRow opening={o} />
                                            </li>
                                        ))}
                                    </ul>
                                    {left > 0 && (
                                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 pl-3 max-sm:pl-1">
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => {
                                                    focusSlug.current = items[limit]!.slug;
                                                    update({
                                                        shown: {
                                                            ...shown,
                                                            [shelf.id]: limit + PAGE,
                                                        },
                                                    });
                                                }}
                                            >
                                                {left > PAGE
                                                    ? `Show ${PAGE} more`
                                                    : left === 1
                                                      ? "Show the last one"
                                                      : `Show the last ${left}`}
                                            </Button>
                                            <span className="text-sm tabular-nums text-faint-foreground">
                                                {limit} of {items.length} shown
                                            </span>
                                        </div>
                                    )}
                                </>
                            ) : (
                                <p className="mt-4 text-muted-foreground">
                                    {mine
                                        ? "You haven't starred an opening here yet."
                                        : `No ${level} openings here yet.`}{" "}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            mine
                                                ? update({ mine: false })
                                                : update({ level: "all" })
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
            </div>
            {query.trim() && matches === 0 && (
                <p className="mt-10 text-muted-foreground">
                    No opening or line matches “{query.trim()}”.{" "}
                    <button
                        type="button"
                        onClick={() => update({ query: "" })}
                        className="rounded text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        Clear search
                    </button>
                </p>
            )}
        </>
    );
}

// Chips that belong together (White/Black, Beginner/Intermediate) share one border. The group
// is named for screen readers; the chips say what they are, so there is no visible label.
function ChipGroup({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div
            role="group"
            aria-label={label}
            className="inline-flex shrink-0 divide-x divide-border overflow-hidden rounded-full border border-border bg-card max-sm:snap-start"
        >
            {children}
        </div>
    );
}

// A filter that is on while pressed and off when pressed again. Only pressed chips use the
// accent, so the brass shows exactly what is narrowing the list. A chip that would leave no
// openings is disabled.
function FilterChip({
    pressed,
    count,
    onClick,
    children,
}: {
    pressed: boolean;
    count: number;
    onClick: () => void;
    children: React.ReactNode;
}) {
    const empty = count === 0 && !pressed;
    return (
        <button
            type="button"
            aria-pressed={pressed}
            disabled={empty}
            onClick={onClick}
            className={cn(
                "flex h-9 select-none items-center gap-1.5 whitespace-nowrap px-3.5 text-sm transition-colors press max-sm:h-11",
                "focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                pressed
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground max-sm:active:bg-muted",
                empty &&
                    "cursor-not-allowed text-faint-foreground hover:bg-transparent hover:text-faint-foreground [&>[aria-hidden]]:opacity-50",
            )}
        >
            {children}
            <span
                className={cn(
                    "text-xs tabular-nums",
                    pressed ? "text-primary-foreground/75" : "text-faint-foreground",
                )}
            >
                {count}
            </span>
        </button>
    );
}

// The chosen piece set's king for each side, in its real colours (the colour is the meaning).
function SidePiece({ side }: { side: "white" | "black" }) {
    return (
        <span
            aria-hidden
            className="-ml-1 inline-block size-5 bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: side === "white" ? "var(--piece-wK)" : "var(--piece-bK)" }}
        />
    );
}
