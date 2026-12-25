// Pure: which games are either side of the one on screen ("Newer game", "Older game"), from the
// order the list last showed (game-order.ts) and the history as far as it's known. Imports are
// relative and types only, so scripts/check-progress.ts can test it.
import type { Color, GameResult } from "../../lib/game-insights";
import type { GameOrder } from "./game-order";

// What a GameRecord (lib/chesscom.ts) has that the order needs.
type Game = { id: string; result: GameResult; color: Color; timeClass: string };

export type History = {
    games: Game[]; // newest first, as far as they're known
    checked: number; // how many of the newest are confirmed: nothing is missing among them
    complete: boolean; // every month has been read
};

// One side: the game there, or null; then `end` says there is none, and without it there may
// still be one in the months not read yet.
export type Side = { id: string | null; end: boolean };

const RESULT: Record<string, Game["result"]> = { wins: "win", losses: "loss", draws: "draw" };

// The list's filters (its search string) as a test on a game, or null when they need more than the
// game itself: its opening's name, or our lines (a lesson, "Left the line").
function filterOf(list: string): ((g: Game) => boolean) | null {
    const p = new URLSearchParams(list);
    const result = p.get("result");
    if (p.get("opening") || p.get("lesson") || result === "left") return null;
    const color = p.get("color");
    const time = p.get("time");
    return (g) =>
        (!result || !RESULT[result] || g.result === RESULT[result]) &&
        (!color || g.color === color) &&
        (!time || g.timeClass === time);
}

// The order to follow. The list's own when it was complete; when it could still grow, its filters
// applied to the history, or for a filter that can't be applied here, its games and then the
// rest of the history. Without a list (a hard reload), or for a game it doesn't have, the history.
export function orderFor(
    id: string,
    stored: GameOrder | null,
    list: string,
    history: History | null,
): string[] | null {
    const games = history?.games ?? [];
    const all = games.map((g) => g.id);
    const candidates: string[][] = [];
    if (stored?.complete) candidates.push(stored.ids);
    else if (stored) {
        const passes = filterOf(list);
        if (passes) candidates.push(games.filter(passes).map((g) => g.id));
        else {
            const at = all.indexOf(stored.ids.at(-1) ?? "");
            candidates.push(at < 0 ? stored.ids : [...stored.ids, ...all.slice(at + 1)]);
        }
        candidates.push(stored.ids);
    }
    candidates.push(all);
    return candidates.find((ids) => ids.includes(id)) ?? null;
}

export function neighbours(
    id: string,
    stored: GameOrder | null,
    list: string,
    history: History | null,
): { newer: Side; older: Side } {
    const ids = orderFor(id, stored, list, history);
    const whole = (stored?.complete && stored.ids.includes(id)) || (history?.complete ?? false);
    const at = ids ? ids.indexOf(id) : -1;
    const newer = ids && at > 0 ? ids[at - 1]! : null;
    const older = ids && at >= 0 ? (ids[at + 1] ?? null) : null;
    // The history is read newest first, so its newer end is known long before its older one.
    const place = history ? history.games.findIndex((g) => g.id === id) : -1;
    const confirmed = history !== null && place >= 0 && place < history.checked;
    return {
        newer: { id: newer, end: newer === null && (whole || confirmed) },
        older: { id: older, end: older === null && whole },
    };
}
