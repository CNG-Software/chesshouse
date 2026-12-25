"use client";

// What the games list (your-games.tsx) and the game viewer (game-viewer.tsx) share: the book
// (fetched from the static /data/book route, so no lesson data ships in these bundles) and the
// words for a game: its result, its time class and when it was played.
import { Move } from "@/components/figurine";
import type { GameHow, GameRecord, TimeClass } from "@/lib/chesscom";
import type { BookLine } from "@/lib/game-insights";

let bookLoad: Promise<BookLine[]> | null = null;

export function loadBook(): Promise<BookLine[]> {
    if (!bookLoad) {
        bookLoad = fetch("/data/book").then((r) => {
            if (!r.ok) throw new Error(`book: ${r.status}`);
            return r.json() as Promise<BookLine[]>;
        });
        bookLoad.catch(() => (bookLoad = null)); // a failed load can be retried
    }
    return bookLoad;
}

// The list's address parameters (your-games.tsx); anything else is dropped from `list`.
const LIST_PARAMS = ["page", "result", "color", "time", "opening", "lesson"];

// The list's own search string with only its parameters, each value capped, or "".
function cleanList(list: string): string {
    const from = new URLSearchParams(list);
    const out = new URLSearchParams();
    for (const k of LIST_PARAMS) {
        const v = from.get(k);
        if (v) out.set(k, v.slice(0, 120));
    }
    return out.toString();
}

// The viewer's address for a game. `list` is the list's search string (its page and filters),
// carried along so "Back to your games" returns to the same page, even with no Back button.
export function gameHref(id: string, list?: string): string {
    const back = list ? cleanList(list) : "";
    const extra = back ? `&list=${encodeURIComponent(back)}` : "";
    return `/games/game?id=${encodeURIComponent(id)}${extra}`;
}

// The list's address from the viewer's `list` parameter (validated), or the plain list.
export function listHref(list: string | null): string {
    const back = list ? cleanList(list) : "";
    return back ? `/games?${back}` : "/games";
}

const WON: Partial<Record<GameHow, string>> = {
    checkmate: "Won by checkmate",
    resignation: "Won by resignation",
    time: "Won on time",
    abandonment: "Won by abandonment",
};
const LOST: Partial<Record<GameHow, string>> = {
    checkmate: "Lost by checkmate",
    resignation: "Lost by resignation",
    time: "Lost on time",
    abandonment: "Lost by abandonment",
};
const DREW: Partial<Record<GameHow, string>> = {
    agreement: "Drew by agreement",
    repetition: "Drew by repetition",
    stalemate: "Drew by stalemate",
    insufficient: "Drew by insufficient material",
    "fifty-moves": "Drew by the 50-move rule",
};

// "Lost on time", "Won by checkmate", "Drew by repetition".
export function resultWords(g: Pick<GameRecord, "result" | "how">): string {
    if (g.result === "win") return WON[g.how] ?? "Won";
    if (g.result === "loss") return LOST[g.how] ?? "Lost";
    return DREW[g.how] ?? "Drew";
}

const TIME_CLASS: Record<TimeClass, string> = {
    bullet: "Bullet",
    blitz: "Blitz",
    rapid: "Rapid",
    daily: "Daily",
    other: "Game",
};
export const timeClassWord = (t: TimeClass) => TIME_CLASS[t];

const DAY = 86_400_000;

// "today", "yesterday", "3 days ago", "2 weeks ago", then the date ("4 Nov", "4 Nov 2025").
export function whenPlayed(iso: string, now: Date): string {
    const then = new Date(iso);
    const days = Math.floor((startOfDay(now) - startOfDay(then)) / DAY);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 7) return `${days} days ago`;
    if (days < 28) {
        const weeks = Math.floor(days / 7);
        return weeks === 1 ? "a week ago" : `${weeks} weeks ago`;
    }
    return then.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        ...(then.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
    });
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// "opp (1250)", or just the name when Chess.com sent no rating.
export const withRating = (name: string, rating: number | null) =>
    rating === null ? name : `${name} (${rating})`;

// A 0-based ply's move number: ply 0 is White's first move.
export const moveNo = (ply: number) => Math.floor(ply / 2) + 1;

// "9.♘f3" or "9...h6", in figurines like every other move on the site.
export function Numbered({
    ply,
    san,
    className,
}: {
    ply: number;
    san: string;
    className?: string;
}) {
    return (
        <span className={className ? `whitespace-nowrap ${className}` : "whitespace-nowrap"}>
            {moveNo(ply)}
            {ply % 2 === 0 ? "." : "..."}
            <Move san={san} />
        </span>
    );
}

export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

// 1240 -> "1,240".
export const thousands = (n: number) => n.toLocaleString("en-GB");
