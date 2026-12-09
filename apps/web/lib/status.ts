// Human wording for a line's spaced-repetition status, and per-opening progress.
import type { Opening } from "@chesshouse/openings";
import { lineKey } from "@chesshouse/openings/keys";
import { statusOf, type LineStatus, type ProgressState } from "@/lib/progress";

export function statusLabel(s: LineStatus, now: Date): string {
    if (s.kind === "new") return "New";
    if (s.kind === "due") return "Due now";
    return `${s.state === "learning" ? "Learning · back" : "Review"} ${inTime(s.due, now)}`;
}

export function inTime(when: Date, now: Date): string {
    const mins = Math.round((when.getTime() - now.getTime()) / 60_000);
    if (mins < 60) return `in ${Math.max(1, mins)} min`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `in ${hours} h`;
    const days = Math.round(hours / 24);
    if (days < 45) return `in ${days} day${days === 1 ? "" : "s"}`;
    return `in ${Math.round(days / 30)} months`;
}

// Share of an opening's lines the learner has drilled at least once (0..1), and how many are due.
export function openingProgress(
    o: Pick<Opening, "slug"> & { lines: { id: string }[] },
    p: ProgressState,
    now: Date,
): { drilled: number; due: number; total: number } {
    let drilled = 0;
    let due = 0;
    for (const l of o.lines) {
        const s = statusOf(p.lines[lineKey(o.slug, l.id)], now);
        if (s.kind !== "new") drilled++;
        if (s.kind === "due") due++;
    }
    return { drilled, due, total: o.lines.length };
}
