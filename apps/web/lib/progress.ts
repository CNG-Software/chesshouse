// The ONE place learner progress is read and written (docs/decisions/learning.md).
// It lives in localStorage, always. When the learner is signed in, ./progress-sync (imported
// only from here) also saves each change to Supabase and merges account progress in on sign-in.
// Each line is one FSRS card. A drill grades the card: no mistakes = Good, one = Hard,
// two or more (or the answer was revealed) = Again.
import { useSyncExternalStore } from "react";
import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from "ts-fsrs";
import { clearRemote, connectSync, queuePush } from "./progress-sync";

export { Rating };

export const STORAGE_KEY = "chesshouse.progress.v1";

type StoredCard = Omit<Card, "due" | "last_review"> & { due: string; last_review: string | null };

export type LineProgress = {
    learnedAt: string | null; // finished the guided walkthrough at least once
    card: StoredCard | null; // null until the first drill
    lastDrill: { at: string; mistakes: number; revealed: number } | null;
    // Trouble spots: the learner moves of this line they keep getting wrong, keyed by ply
    // (String(index into line.steps)). `at` changes whenever the spots change; a sync merge keeps
    // the side with the later `at`, whole. Absent until the first miss; once the last spot is
    // resolved it stays as `{ at, spots: {} }`, a tombstone, so the merge can't bring spots back.
    trouble?: Trouble;
};

// A learner move in a line: its index into line.steps, and the move itself.
export type MoveRef = { ply: number; uci: string; san: string };
// misses: times missed in total; clean: right-first-time passes since the last miss (two resolve it).
export type TroubleMark = { uci: string; san: string; misses: number; clean: number; at: string };
export type Trouble = { at: string; spots: Record<string, TroubleMark> };
export type TroubleSpot = { key: string; ply: number; mark: TroubleMark };

// What a drill reports. `missed`: learner moves with a wrong legal try or a shown answer.
// `played`: every learner move played in the run (missed ones included).
export type DrillResult = {
    mistakes: number;
    revealed: number;
    missed?: MoveRef[];
    played?: MoveRef[];
};
export type PracticeResult = { missed: MoveRef[]; played: MoveRef[] };

export type ProgressState = {
    version: 1;
    lines: Record<string, LineProgress>;
    // The opening last studied (learn or drill), for "Continue" on the landing page.
    lastOpened?: { slug: string; at: string };
    // Openings the learner starred into their own repertoire, by slug. A removal is kept as
    // { on: false } (a tombstone) so syncing can't bring back an older star.
    repertoire?: Record<string, RepertoireMark>;
};

export type RepertoireMark = { on: boolean; at: string };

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
const BLANK_LINE: LineProgress = { learnedAt: null, card: null, lastDrill: null };
// Right-first-time passes in a row that resolve a trouble spot.
const RESOLVE_AFTER = 2;

// --- Pure logic (scripts/check-progress.ts tests these directly) -------------------------------

// Builds a state, leaving out empty optional parts so stored JSON stays minimal.
function stateOf(
    lines: Record<string, LineProgress>,
    lastOpened: ProgressState["lastOpened"],
    repertoire: ProgressState["repertoire"],
): ProgressState {
    const s: ProgressState = { version: 1, lines };
    if (lastOpened) s.lastOpened = lastOpened;
    if (repertoire && Object.keys(repertoire).length) s.repertoire = repertoire;
    return s;
}

function cleanLastOpened(v: unknown): ProgressState["lastOpened"] {
    const last = v as ProgressState["lastOpened"] | null | undefined;
    return last && typeof last.slug === "string" && typeof last.at === "string"
        ? { slug: last.slug, at: last.at }
        : undefined;
}

// Untrusted repertoire data (storage or network): keep only well-formed marks.
function cleanRepertoire(v: unknown): Record<string, RepertoireMark> {
    const out: Record<string, RepertoireMark> = {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return out;
    for (const [slug, m] of Object.entries(v as Record<string, unknown>)) {
        const mark = m as Partial<RepertoireMark> | null;
        if (slug && mark && typeof mark.on === "boolean" && typeof mark.at === "string")
            out[slug] = { on: mark.on, at: mark.at };
    }
    return out;
}

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isCount = (v: unknown, min: number): v is number => Number.isInteger(v) && Number(v) >= min;

// Untrusted trouble data (storage or network): a malformed object is dropped whole, a malformed
// spot alone. An empty `spots` is kept: it is a tombstone (see nextTrouble).
function cleanTrouble(v: unknown): Trouble | undefined {
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const t = v as Partial<Trouble>;
    if (!isIso(t.at) || !t.spots || typeof t.spots !== "object" || Array.isArray(t.spots))
        return undefined;
    const spots: Record<string, TroubleMark> = {};
    for (const [ply, m] of Object.entries(t.spots as Record<string, unknown>)) {
        const mark = m as Partial<TroubleMark> | null;
        if (
            /^\d+$/.test(ply) &&
            mark &&
            typeof mark.uci === "string" &&
            mark.uci &&
            typeof mark.san === "string" &&
            mark.san &&
            isCount(mark.misses, 1) &&
            isCount(mark.clean, 0) &&
            mark.clean < RESOLVE_AFTER &&
            isIso(mark.at)
        )
            spots[ply] = {
                uci: mark.uci,
                san: mark.san,
                misses: mark.misses,
                clean: mark.clean,
                at: mark.at,
            };
    }
    return { at: t.at, spots };
}

// A stored line with its trouble cleaned; the rest of the line is kept as it is.
function cleanLine(p: LineProgress): LineProgress {
    if (!p || typeof p !== "object" || !("trouble" in p)) return p;
    const { trouble, ...rest } = p;
    const t = cleanTrouble(trouble);
    return t ? { ...rest, trouble: t } : rest;
}

export function parse(raw: string | null): ProgressState {
    if (!raw) return EMPTY;
    try {
        const data = JSON.parse(raw) as Partial<ProgressState>;
        if (data.version === 1 && data.lines && typeof data.lines === "object") {
            const lines: Record<string, LineProgress> = {};
            for (const [k, p] of Object.entries(data.lines))
                if (p && typeof p === "object" && !Array.isArray(p)) lines[k] = cleanLine(p);
            return stateOf(
                lines,
                cleanLastOpened(data.lastOpened),
                cleanRepertoire(data.repertoire),
            );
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

export function withRepertoire(
    state: ProgressState,
    slug: string,
    on: boolean,
    now: Date,
): ProgressState {
    return { ...state, repertoire: { ...state.repertoire, [slug]: { on, at: now.toISOString() } } };
}

export function inRepertoire(state: ProgressState, slug: string): boolean {
    return state.repertoire?.[slug]?.on === true;
}

export function repertoireSlugs(state: ProgressState): string[] {
    return Object.entries(state.repertoire ?? {})
        .filter(([, m]) => m.on)
        .map(([slug]) => slug);
}

export function withDrill(
    state: ProgressState,
    key: string,
    result: DrillResult,
    now: Date,
): ProgressState {
    const prev = state.lines[key] ?? BLANK_LINE;
    const card = prev.card ? toCard(prev.card) : createEmptyCard(now);
    const next = scheduler.next(card, now, gradeFor(result.mistakes, result.revealed)).card;
    const trouble = nextTrouble(prev.trouble, result.missed, result.played, now);
    const line: LineProgress = {
        learnedAt: prev.learnedAt ?? now.toISOString(),
        card: fromCard(next),
        lastDrill: { at: now.toISOString(), mistakes: result.mistakes, revealed: result.revealed },
    };
    if (trouble) line.trouble = trouble;
    return { ...state, lines: { ...state.lines, [key]: line } };
}

// --- Trouble spots (docs/decisions/learning.md) ---------------------------------------------------

const validRef = (r: MoveRef) =>
    Number.isInteger(r.ply) && r.ply >= 0 && typeof r.uci === "string" && r.uci !== "";

// A line's trouble after one run. Each missed move becomes a spot or counts one more miss, and its
// clean streak restarts. Each move played right where a spot exists adds one to its streak, and
// RESOLVE_AFTER in a row resolve it. A spot whose uci no longer matches the move at its ply (the
// lesson was edited) starts over on a miss and is dropped on a clean pass.
//
// Returns `prev` itself when nothing changed. When the last spot goes, `{ at, spots: {} }` is
// kept as a TOMBSTONE rather than deleting `trouble`: mergeProgress keeps the side with the later
// `trouble.at`, whole, so the resolving side must still carry its `at`, or an older device's copy
// of the spot would win the merge and bring it back. Readers treat empty spots as none.
function nextTrouble(
    prev: Trouble | undefined,
    missed: MoveRef[] = [],
    played: MoveRef[] = [],
    now: Date,
): Trouble | undefined {
    const at = now.toISOString();
    const spots = { ...prev?.spots };
    let changed = false;
    const missedPlies = new Set<number>();
    for (const m of missed) {
        if (!validRef(m) || missedPlies.has(m.ply)) continue;
        missedPlies.add(m.ply);
        const old = spots[m.ply];
        const misses = (old?.uci === m.uci ? old.misses : 0) + 1;
        spots[m.ply] = { uci: m.uci, san: m.san, misses, clean: 0, at };
        changed = true;
    }
    const playedPlies = new Set<number>(); // a ply counts once per run, however often it's passed
    for (const p of played) {
        const old = spots[p.ply];
        if (!validRef(p) || missedPlies.has(p.ply) || playedPlies.has(p.ply) || !old) continue;
        playedPlies.add(p.ply);
        const clean = old.clean + 1;
        if (old.uci !== p.uci || clean >= RESOLVE_AFTER) delete spots[p.ply];
        else spots[p.ply] = { ...old, clean };
        changed = true;
    }
    return changed ? { at, spots } : prev;
}

// A short practice drill around a trouble spot: updates the line's trouble spots only. The FSRS
// card, lastDrill and learnedAt stay as they were, since a partial run shouldn't reschedule the
// line. Returns `state` itself when nothing changed (no spot to update, nothing missed).
export function withPractice(
    state: ProgressState,
    key: string,
    result: PracticeResult,
    now: Date,
): ProgressState {
    const prev = state.lines[key];
    const trouble = nextTrouble(prev?.trouble, result.missed, result.played, now);
    if (!trouble || trouble === prev?.trouble) return state;
    return { ...state, lines: { ...state.lines, [key]: { ...(prev ?? BLANK_LINE), trouble } } };
}

// Drops one spot (its move no longer matches the lesson, e.g. the line was edited). The last
// spot leaves a tombstone, as in nextTrouble. Returns `state` itself when there is no such spot.
export function withoutTrouble(
    state: ProgressState,
    key: string,
    ply: number,
    now: Date,
): ProgressState {
    const prev = state.lines[key];
    if (!prev?.trouble?.spots[ply]) return state;
    const spots = { ...prev.trouble.spots };
    delete spots[ply];
    const trouble: Trouble = { at: now.toISOString(), spots };
    return { ...state, lines: { ...state.lines, [key]: { ...prev, trouble } } };
}

// Every trouble spot across lines: most missed first, then most recently missed.
export function troubleSpots(state: ProgressState): TroubleSpot[] {
    const out: TroubleSpot[] = [];
    for (const [key, p] of Object.entries(state.lines))
        for (const [ply, mark] of Object.entries(p?.trouble?.spots ?? {}))
            out.push({ key, ply: Number(ply), mark });
    return out.sort(
        (a, b) =>
            b.mark.misses - a.mark.misses ||
            b.mark.at.localeCompare(a.mark.at) ||
            a.key.localeCompare(b.key) ||
            a.ply - b.ply,
    );
}

// Lines due now, most overdue first.
export function dueKeys(state: ProgressState, now: Date): string[] {
    return Object.entries(state.lines)
        .filter(([, p]) => statusOf(p, now).kind === "due")
        .sort(([, a], [, b]) => a.card!.due.localeCompare(b.card!.due))
        .map(([k]) => k);
}

// --- Account sync (pure; ./progress-sync does the I/O) ---------------------------------------

// One database row per line (supabase/migrations: public.line_progress).
export type LineRow = {
    line_key: string;
    learned_at: string | null;
    card: StoredCard | null;
    last_drill: LineProgress["lastDrill"];
    trouble: Trouble | null;
};

// Rows from the network are untrusted: anything malformed is dropped, not crashed on.
export function fromRows(
    rows: unknown[],
    lastOpened: unknown,
    repertoire: unknown = null,
): ProgressState {
    const lines: Record<string, LineProgress> = {};
    for (const r of rows) {
        if (!r || typeof r !== "object") continue;
        const row = r as Partial<LineRow>;
        if (typeof row.line_key !== "string" || !row.line_key) continue;
        const card =
            row.card && typeof row.card === "object" && isIso(row.card.due) ? row.card : null;
        const drill =
            row.last_drill && typeof row.last_drill === "object" && isIso(row.last_drill.at)
                ? row.last_drill
                : null;
        const line: LineProgress = {
            learnedAt: isIso(row.learned_at) ? row.learned_at : null,
            card: card && drill ? card : null,
            lastDrill: card && drill ? drill : null,
        };
        const trouble = cleanTrouble(row.trouble);
        if (trouble) line.trouble = trouble;
        lines[row.line_key] = line;
    }
    const last = cleanLastOpened(lastOpened);
    return stateOf(lines, last && isIso(last.at) ? last : undefined, cleanRepertoire(repertoire));
}

export function toRow(key: string, p: LineProgress): LineRow {
    return {
        line_key: key,
        learned_at: p.learnedAt,
        card: p.card,
        last_drill: p.lastDrill,
        trouble: p.trouble ?? null,
    };
}

const later = (a: string | null | undefined, b: string | null | undefined) =>
    (a ?? "") >= (b ?? "") ? a : b;
const earlier = (a: string | null, b: string | null) => (!a ? b : !b ? a : a <= b ? a : b);

// Browser progress + account progress, line by line. The review schedule (card + last drill)
// comes from whichever side drilled the line most recently; a line learned on either side stays
// learned (the earliest date wins); lines on only one side are kept. Trouble spots come, whole,
// from the side whose `trouble.at` is later (none counts as oldest); a resolved spot stays
// resolved because resolving leaves a tombstone carrying its `at` (see nextTrouble).
export function mergeProgress(local: ProgressState, remote: ProgressState): ProgressState {
    const lines: Record<string, LineProgress> = { ...remote.lines };
    for (const [key, mine] of Object.entries(local.lines)) {
        const theirs = lines[key];
        if (!theirs) {
            lines[key] = mine;
            continue;
        }
        const drilled = (mine.lastDrill?.at ?? "") >= (theirs.lastDrill?.at ?? "") ? mine : theirs;
        const fresher = (mine.trouble?.at ?? "") >= (theirs.trouble?.at ?? "") ? mine : theirs;
        const line: LineProgress = {
            learnedAt: earlier(mine.learnedAt, theirs.learnedAt),
            card: drilled.card,
            lastDrill: drilled.lastDrill,
        };
        if (fresher.trouble) line.trouble = fresher.trouble;
        lines[key] = line;
    }
    const a = local.lastOpened;
    const b = remote.lastOpened;
    const lastOpened = a && b ? (later(a.at, b.at) === a.at ? a : b) : (a ?? b);
    // Stars: per opening, the most recent add or remove wins.
    const repertoire: Record<string, RepertoireMark> = { ...remote.repertoire };
    for (const [slug, mine] of Object.entries(local.repertoire ?? {})) {
        const theirs = repertoire[slug];
        if (!theirs || mine.at >= theirs.at) repertoire[slug] = mine;
    }
    return stateOf(lines, lastOpened, repertoire);
}

// Whether the account-wide row (last opening, repertoire) changed.
export function learnerChanged(prev: ProgressState, next: ProgressState): boolean {
    return prev.lastOpened !== next.lastOpened || prev.repertoire !== next.repertoire;
}

// Keys whose progress changed between two states (for pushing only what changed).
export function changedKeys(prev: ProgressState, next: ProgressState): string[] {
    return Object.keys(next.lines).filter((k) => next.lines[k] !== prev.lines[k]);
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

function save(next: ProgressState, store: Store): void {
    try {
        store.set(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Storage full or blocked (private mode): progress just isn't saved this time.
    }
    for (const l of listeners) l();
}

function write(update: (s: ProgressState) => ProgressState, store = browserStore()): void {
    if (!store) return;
    const prev = readProgress(store);
    const next = update(prev);
    save(next, store);
    queuePush(changedKeys(prev, next), learnerChanged(prev, next));
}

export function markLearned(key: string): void {
    write((s) => withLearned(s, key, new Date()));
}

export function toggleRepertoire(slug: string): void {
    write((s) => withRepertoire(s, slug, !inRepertoire(s, slug), new Date()));
}

export function markOpened(slug: string): void {
    write((s) => withOpened(s, slug, new Date()));
}

export function recordDrill(key: string, result: DrillResult): void {
    write((s) => withDrill(s, key, result, new Date()));
}

export function recordPractice(key: string, result: PracticeResult): void {
    write((s) => withPractice(s, key, result, new Date()));
}

export function dropTrouble(key: string, ply: number): void {
    write((s) => withoutTrouble(s, key, ply, new Date()));
}

// Starts over everywhere: this browser and, when signed in, the account.
export function resetProgress(): void {
    write(() => EMPTY);
    clearRemote();
}

let syncing = false;
function startSync(): void {
    const store = browserStore();
    if (syncing || !store) return;
    syncing = true;
    connectSync({
        read: () => readProgress(store),
        replace: (next) => save(next, store),
        merge: mergeProgress,
        fromRows,
        toRow,
    });
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    startSync();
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
