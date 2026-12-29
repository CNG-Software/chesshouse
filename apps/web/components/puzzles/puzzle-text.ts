// Wording for when puzzles come back.
import type { ProgressState, PuzzleMark } from "@/lib/progress";

// "tomorrow", "in 3 days": by the learner's calendar, since a puzzle returns a whole number of
// days after the try.
function dayWord(when: Date, now: Date): string {
    const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((midnight(when) - midnight(now)) / 86_400_000);
    return days <= 0 ? "later today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

// The day one puzzle comes back, or null when nothing is scheduled ahead.
export function comesBack(mark: PuzzleMark | undefined, now: Date): string | null {
    if (!mark?.due) return null;
    const due = new Date(mark.due);
    return due > now ? dayWord(due, now) : null;
}

// "2 come back tomorrow and 1 in 3 days." Null when none of these puzzles is on its way back.
export function returning(state: ProgressState, ids: string[], now: Date): string | null {
    const byDay = new Map<string, number>();
    const marks = ids
        .flatMap((id) => state.puzzles?.[id] ?? [])
        .sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
    for (const mark of marks) {
        const when = comesBack(mark, now);
        if (when) byDay.set(when, (byDay.get(when) ?? 0) + 1);
    }
    const parts = [...byDay].map(([when, n], i) =>
        i === 0 ? `${n} ${n === 1 ? "comes" : "come"} back ${when}` : `${n} ${when}`,
    );
    if (parts.length === 0) return null;
    const last = parts.pop()!;
    return `${parts.length > 0 ? `${parts.join(", ")} and ` : ""}${last}.`;
}
