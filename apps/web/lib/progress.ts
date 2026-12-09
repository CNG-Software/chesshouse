// The ONE place learner progress is read and written (docs/decisions/learning.md).
// Today it lives in localStorage; when accounts arrive, only the Store below changes.
// Each line is one FSRS card. A drill grades the card: no mistakes = Good, one = Hard,
// two or more (or the answer was revealed) = Again.
import { useSyncExternalStore } from "react";
import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from "ts-fsrs";

export { Rating };

export const STORAGE_KEY = "chesshouse.progress.v1";

type StoredCard = Omit<Card, "due" | "last_review"> & { due: string; last_review: string | null };

export type LineProgress = {
    learnedAt: string | null; // finished the guided walkthrough at least once
    card: StoredCard | null; // null until the first drill
    lastDrill: { at: string; mistakes: number; revealed: number } | null;
};

export type ProgressState = {
    version: 1;
    lines: Record<string, LineProgress>;
    // The opening last studied (learn or drill), for "Continue" on the landing page.
    lastOpened?: { slug: string; at: string };
};

export type LineStatus =
    | { kind: "new" } // never drilled
    | { kind: "due"; since: Date }
    | { kind: "scheduled"; due: Date; state: "learning" | "review" };

export type Store = {
    get(key: string): string | null;
    set(key: string, value: string): void;
};

const EMPTY: ProgressState = { version: 1, lines: {} };
const scheduler = fsrs({ enable_fuzz: false });

// --- Pure logic (scripts/check-progress.ts tests these directly) -------------------------------

export function parse(raw: string | null): ProgressState {
    if (!raw) return EMPTY;
    try {
        const data = JSON.parse(raw) as Partial<ProgressState>;
        if (data.version === 1 && data.lines && typeof data.lines === "object") {
            const last = data.lastOpened;
            const lastOpened =
                last && typeof last.slug === "string" && typeof last.at === "string"
                    ? { slug: last.slug, at: last.at }
                    : undefined;
            return lastOpened
                ? { version: 1, lines: data.lines, lastOpened }
                : { version: 1, lines: data.lines };
        }
    } catch {
        // fall through: unreadable progress starts fresh rather than crashing the app
    }
    return EMPTY;
}

export function gradeFor(mistakes: number, revealed: number): Grade {
    if (revealed > 0 || mistakes >= 2) return Rating.Again;
    if (mistakes === 1) return Rating.Hard;
    return Rating.Good;
}

export function statusOf(p: LineProgress | undefined, now: Date): LineStatus {
    if (!p?.card) return { kind: "new" };
    const due = new Date(p.card.due);
    if (due <= now) return { kind: "due", since: due };
    const learning = p.card.state === State.Learning || p.card.state === State.Relearning;
    return { kind: "scheduled", due, state: learning ? "learning" : "review" };
}

export function withLearned(state: ProgressState, key: string, now: Date): ProgressState {
    const prev = state.lines[key] ?? { learnedAt: null, card: null, lastDrill: null };
    return {
        ...state,
        lines: { ...state.lines, [key]: { ...prev, learnedAt: now.toISOString() } },
    };
}

export function withOpened(state: ProgressState, slug: string, now: Date): ProgressState {
    return { ...state, lastOpened: { slug, at: now.toISOString() } };
}

export function withDrill(
    state: ProgressState,
    key: string,
    result: { mistakes: number; revealed: number },
    now: Date,
): ProgressState {
    const prev = state.lines[key] ?? { learnedAt: null, card: null, lastDrill: null };
    const card = prev.card ? toCard(prev.card) : createEmptyCard(now);
    const next = scheduler.next(card, now, gradeFor(result.mistakes, result.revealed)).card;
    return {
        ...state,
        lines: {
            ...state.lines,
            [key]: {
                learnedAt: prev.learnedAt ?? now.toISOString(),
                card: fromCard(next),
                lastDrill: { at: now.toISOString(), ...result },
            },
        },
    };
}

// Lines due now, most overdue first.
export function dueKeys(state: ProgressState, now: Date): string[] {
    return Object.entries(state.lines)
        .filter(([, p]) => statusOf(p, now).kind === "due")
        .sort(([, a], [, b]) => a.card!.due.localeCompare(b.card!.due))
        .map(([k]) => k);
}

function toCard(c: StoredCard): Card {
    return {
        ...c,
        due: new Date(c.due),
        last_review: c.last_review ? new Date(c.last_review) : undefined,
    };
}

function fromCard(c: Card): StoredCard {
    return { ...c, due: c.due.toISOString(), last_review: c.last_review?.toISOString() ?? null };
}

// --- Browser storage + React --------------------------------------------------------------------

const listeners = new Set<() => void>();
let cache: { raw: string | null; state: ProgressState } = { raw: null, state: EMPTY };

function browserStore(): Store | null {
    if (typeof window === "undefined") return null;
    return {
        get: (k) => window.localStorage.getItem(k),
        set: (k, v) => window.localStorage.setItem(k, v),
    };
}

export function readProgress(store: Store | null = browserStore()): ProgressState {
    if (!store) return EMPTY;
    const raw = store.get(STORAGE_KEY);
    if (raw !== cache.raw) cache = { raw, state: parse(raw) };
    return cache.state;
}

function write(update: (s: ProgressState) => ProgressState, store = browserStore()): void {
    if (!store) return;
    const next = update(readProgress(store));
    try {
        store.set(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Storage full or blocked (private mode): progress just isn't saved this time.
    }
    for (const l of listeners) l();
}

export function markLearned(key: string): void {
    write((s) => withLearned(s, key, new Date()));
}

export function markOpened(slug: string): void {
    write((s) => withOpened(s, slug, new Date()));
}

export function recordDrill(key: string, result: { mistakes: number; revealed: number }): void {
    write((s) => withDrill(s, key, result, new Date()));
}

export function resetProgress(): void {
    write(() => EMPTY);
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && listener();
    window.addEventListener("storage", onStorage); // other tabs
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

// Progress for client components. Server render (and the first client render) sees EMPTY,
// so pages render the same everywhere and fill in after hydration.
export function useProgress(): ProgressState {
    return useSyncExternalStore(
        subscribe,
        () => readProgress(),
        () => EMPTY,
    );
}
