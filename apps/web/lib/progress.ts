// The ONE place learner progress is read and written (docs/decisions/learning.md).
// It lives in localStorage, always. When the learner is signed in, ./progress-sync (imported
// only from here) also saves each change to Supabase and merges account progress in on sign-in.
// Each line is one FSRS card. A drill grades the card: no mistakes = Good, one = Hard,
// two or more (or the answer was revealed) = Again.
import { useSyncExternalStore } from "react";
import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from "ts-fsrs";
import { clearRemote, connectSync, queuePush } from "./progress-sync";
import type { HoleSpot } from "./game-insights";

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
    // The linked Chess.com account ("Your games", lib/game-insights.ts). `at` changes with the
    // username, and a sync merge keeps the later `at` (an unlink is { username: null }, a
    // tombstone). `through` is the newest game whose holes were already added as trouble spots,
    // so no device adds them twice; a merge keeps the later `through`. `last` is the most recently
    // linked username, kept through an unlink, so relinking it keeps `through` (no double count).
    chesscom?: ChessComLink;
    // Opening puzzles the learner has tried, by puzzle id.
    puzzles?: Record<string, PuzzleMark>;
};

// solved: solved cleanly at least once (no wrong move, no shown answer); it never goes back.
// step: where a missed puzzle is on its way back. 0: nothing scheduled. 1: missed, returns a day
// later. 2: solved cleanly on that return, returns once more three days later. `due` is set
// exactly when step isn't 0. `at` changes with every recorded try, and a merge keeps the later.
export type PuzzleMark = {
    slug: string;
    at: string;
    solved: boolean;
    step: 0 | 1 | 2;
    due: string | null;
};
export type PuzzleRef = { id: string; slug: string };
// An opening's puzzle ids, easiest first.
export type PuzzleSet = { slug: string; ids: string[] };

export type RepertoireMark = { on: boolean; at: string };
export type ChessComLink = {
    username: string | null;
    at: string;
    through: string | null;
    last: string | null;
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
const BLANK_LINE: LineProgress = { learnedAt: null, card: null, lastDrill: null };
// Right-first-time passes in a row that resolve a trouble spot.
const RESOLVE_AFTER = 2;

// --- Pure logic (scripts/check-progress.ts tests these directly) -------------------------------

// Builds a state, leaving out empty optional parts so stored JSON stays minimal.
function stateOf(
    lines: Record<string, LineProgress>,
    lastOpened: ProgressState["lastOpened"],
    repertoire: ProgressState["repertoire"],
    chesscom: ProgressState["chesscom"],
    puzzles?: ProgressState["puzzles"],
): ProgressState {
    const s: ProgressState = { version: 1, lines };
    if (lastOpened) s.lastOpened = lastOpened;
    if (repertoire && Object.keys(repertoire).length) s.repertoire = repertoire;
    if (chesscom) s.chesscom = chesscom;
    if (puzzles && Object.keys(puzzles).length) s.puzzles = puzzles;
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

// Untrusted Chess.com link (storage or network): dropped whole unless `at` is a date, the
// username a string or null, `through` a date, null or absent, and `last` a string, null or
// absent. Names are trimmed, and an empty one reads as null (unlinked). A linked username is
// also `last`.
function cleanChessCom(v: unknown): ChessComLink | undefined {
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const c = v as Partial<Record<keyof ChessComLink, unknown>>;
    if (!isIso(c.at)) return undefined;
    if (c.username !== null && typeof c.username !== "string") return undefined;
    if (c.through !== undefined && c.through !== null && !isIso(c.through)) return undefined;
    if (c.last !== undefined && c.last !== null && typeof c.last !== "string") return undefined;
    const username = c.username?.trim() || null;
    const last = username ?? (c.last?.trim() || null);
    return { username, at: c.at, through: c.through ?? null, last };
}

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

// A full date-time with its offset, in toISOString()'s form (milliseconds, "Z"), or null. Strict
// about the shape, because Date.parse alone also takes "5" and reads dates without an offset in
// the browser's own time zone.
function isoOf(v: unknown): string | null {
    const shape = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;
    return isIso(v) && shape.test(v) ? new Date(v).toISOString() : null;
}

// An untrusted puzzle mark (storage or network): dropped whole when anything is malformed, or
// when `due` is set without a step or missing with one.
function cleanPuzzleMark(v: unknown): PuzzleMark | null {
    if (!v || typeof v !== "object") return null;
    const m = v as Partial<Record<keyof PuzzleMark, unknown>>;
    if (typeof m.slug !== "string" || !m.slug || typeof m.solved !== "boolean") return null;
    const { slug, solved, step } = m;
    if (step !== 0 && step !== 1 && step !== 2) return null;
    const at = isoOf(m.at);
    if (!at) return null;
    if (step === 0)
        return m.due === null || m.due === undefined ? { slug, at, solved, step, due: null } : null;
    const due = isoOf(m.due);
    return due ? { slug, at, solved, step, due } : null;
}

function cleanPuzzles(v: unknown): Record<string, PuzzleMark> {
    const out: Record<string, PuzzleMark> = {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return out;
    for (const [id, m] of Object.entries(v)) {
        const mark = cleanPuzzleMark(m);
        if (id && mark) out[id] = mark;
    }
    return out;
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
                cleanChessCom(data.chesscom),
                cleanPuzzles(data.puzzles),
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

// --- Your games (lib/game-insights.ts; docs/decisions/learning.md) ----------------------------

// Links a Chess.com username (trimmed; empty or null unlinks). An unlink keeps `through` and
// remembers the name in `last`; linking keeps `through` only when the name is `last` again,
// ignoring case, so another account's games are all read afresh and the same account's never
// count twice.
export function withChessCom(
    state: ProgressState,
    username: string | null,
    now: Date,
): ProgressState {
    const name = username?.trim() || null;
    const old = state.chesscom;
    const keep = name === null || old?.last?.toLowerCase() === name.toLowerCase();
    const link: ChessComLink = {
        username: name,
        at: now.toISOString(),
        through: keep ? (old?.through ?? null) : null,
        last: name ?? old?.last ?? null,
    };
    return { ...state, chesscom: link };
}

// Adds the holes from the learner's games as trouble spots: each spot is one miss of our move
// at that ply, through the same rules as a drill (nextTrouble; a repeated spot counts again),
// and `through` moves on to the later of the old one and `through` (`at` is kept: it dates the
// username). Only lines the learner studies get spots: the line was learned or drilled
// (learnedAt or card set, in `state` as passed in), or its opening (the key up to the first "/")
// is starred. Other spots are skipped, and `through` still moves on. Returns `state` itself when
// nothing is linked or nothing changed.
export function withGameHoles(
    state: ProgressState,
    spots: HoleSpot[],
    through: string,
    now: Date,
): ProgressState {
    const link = state.chesscom;
    if (!link) return state;
    let lines = state.lines;
    const studied = (key: string) => {
        const line = state.lines[key];
        const slug = key.split("/")[0]!;
        return Boolean(line?.learnedAt || line?.card) || inRepertoire(state, slug);
    };
    for (const spot of spots) {
        if (!studied(spot.key)) continue;
        const prev = lines[spot.key];
        const missed = [{ ply: spot.ply, uci: spot.uci, san: spot.san }];
        const trouble = nextTrouble(prev?.trouble, missed, [], now);
        if (trouble && trouble !== prev?.trouble)
            lines = { ...lines, [spot.key]: { ...(prev ?? BLANK_LINE), trouble } };
    }
    const newest = later(link.through, through) ?? null;
    if (lines === state.lines && newest === link.through) return state;
    return { ...state, lines, chesscom: { ...link, through: newest } };
}

// Lines due now, most overdue first.
export function dueKeys(state: ProgressState, now: Date): string[] {
    return Object.entries(state.lines)
        .filter(([, p]) => statusOf(p, now).kind === "due")
        .sort(([, a], [, b]) => a.card!.due.localeCompare(b.card!.due))
        .map(([k]) => k);
}

// --- Puzzles (docs/decisions/learning.md) --------------------------------------------------------

// Days until a puzzle at step 1 or 2 comes back, in 24-hour days from the try.
export const PUZZLE_DAYS = { 1: 1, 2: 3 } as const;
export const PUZZLE_MIX = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const isPuzzleDue = (m: PuzzleMark, now: Date) => m.due !== null && new Date(m.due) <= now;

// Records one finished try. clean: solved without a wrong move or a shown answer.
// - Not clean: step 1, due in PUZZLE_DAYS[1] days, whatever the step was; `solved` is kept.
// - Clean with nothing scheduled: solved, and nothing is scheduled.
// - Clean when due: solved; step 1 goes to step 2 (due in PUZZLE_DAYS[2] days), step 2 to step 0.
// - Clean but scheduled and not due yet (retried right away): returns `state` itself.
export function withPuzzle(
    state: ProgressState,
    result: PuzzleRef & { clean: boolean },
    now: Date,
): ProgressState {
    const old = state.puzzles?.[result.id];
    if (result.clean && old && old.step !== 0 && !isPuzzleDue(old, now)) return state;
    const step = !result.clean ? 1 : old?.step === 1 ? 2 : 0;
    const mark: PuzzleMark = {
        slug: result.slug,
        at: now.toISOString(),
        solved: result.clean || old?.solved === true,
        step,
        due: step ? new Date(now.getTime() + PUZZLE_DAYS[step] * DAY_MS).toISOString() : null,
    };
    return { ...state, puzzles: { ...state.puzzles, [result.id]: mark } };
}

// Puzzles due now, most overdue first, then by id.
export function duePuzzles(state: ProgressState, now: Date): PuzzleRef[] {
    // Plain text order, not localeCompare: ids differ by case, and every device must agree.
    const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return Object.entries(state.puzzles ?? {})
        .filter(([, m]) => isPuzzleDue(m, now))
        .sort(([a, x], [b, y]) => order(x.due!, y.due!) || order(a, b))
        .map(([id, m]) => ({ id, slug: m.slug }));
}

// How a set stands. solved: marks with `solved`. tried: any mark. waiting: scheduled, not due yet.
export function puzzleCounts(
    state: ProgressState,
    ids: string[],
    now: Date,
): { total: number; solved: number; tried: number; due: number; waiting: number } {
    const counts = { total: ids.length, solved: 0, tried: 0, due: 0, waiting: 0 };
    for (const id of ids) {
        const mark = state.puzzles?.[id];
        if (!mark) continue;
        counts.tried++;
        if (mark.solved) counts.solved++;
        if (isPuzzleDue(mark, now)) counts.due++;
        else if (mark.step !== 0) counts.waiting++;
    }
    return counts;
}

// What to play next from some sets, at most `size`: first their due puzzles (most overdue first,
// then by id), then the ones never tried, taking one from each set in turn, easiest first. The
// turns start with the set that has the fewest tried puzzles (ties in set order), so a mix over
// many starred openings reaches all of them. A puzzle that is solved, or waiting for its date,
// isn't picked. One opening's page passes its own set with size Infinity; Review's mix passes the
// starred openings with PUZZLE_MIX.
export function pickPuzzles(
    state: ProgressState,
    sets: PuzzleSet[],
    now: Date,
    size: number,
): PuzzleRef[] {
    const slugOf = new Map<string, string>();
    for (const set of sets) for (const id of set.ids) slugOf.set(id, set.slug);
    const picked: PuzzleRef[] = duePuzzles(state, now)
        .filter(({ id }) => slugOf.has(id))
        .map(({ id }) => ({ id, slug: slugOf.get(id)! }));
    const turns = sets
        .map(({ slug, ids }) => {
            const untried = ids.filter((id) => !state.puzzles?.[id]);
            return { slug, untried, tried: ids.length - untried.length };
        })
        .sort((a, b) => a.tried - b.tried);
    const rounds = Math.max(0, ...turns.map((t) => t.untried.length));
    for (let i = 0; i < rounds && picked.length < size; i++)
        for (const { slug, untried } of turns) {
            const id = untried[i];
            if (id !== undefined) picked.push({ id, slug });
        }
    return picked.slice(0, size);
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
    chesscom: unknown = null,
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
    return stateOf(
        lines,
        last && isIso(last.at) ? last : undefined,
        cleanRepertoire(repertoire),
        cleanChessCom(chesscom),
    );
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

// One database row per puzzle (public.puzzle_progress). Postgres writes dates its own way
// ("2026-12-26T10:00:00.12+00:00"), so reading rows normalises them to toISOString()'s form:
// `at` is compared as text. Malformed rows are dropped.
export type PuzzleRow = {
    puzzle_id: string;
    slug: string;
    solved: boolean;
    step: number;
    due: string | null;
    at: string;
};

export function toPuzzleRow(id: string, m: PuzzleMark): PuzzleRow {
    return { puzzle_id: id, slug: m.slug, solved: m.solved, step: m.step, due: m.due, at: m.at };
}

export function fromPuzzleRows(rows: unknown[]): Record<string, PuzzleMark> {
    const out: Record<string, PuzzleMark> = {};
    for (const r of rows) {
        const id = (r as Partial<PuzzleRow> | null)?.puzzle_id;
        const mark = cleanPuzzleMark(r);
        if (typeof id === "string" && id && mark) out[id] = mark;
    }
    return out;
}

const later = (a: string | null | undefined, b: string | null | undefined) =>
    (a ?? "") >= (b ?? "") ? a : b;
const earlier = (a: string | null, b: string | null) => (!a ? b : !b ? a : a <= b ? a : b);

// Browser progress + account progress, line by line. The review schedule (card + last drill)
// comes from whichever side drilled the line most recently; a line learned on either side stays
// learned (the earliest date wins); lines on only one side are kept. Trouble spots come, whole,
// from the side whose `trouble.at` is later (none counts as oldest); a resolved spot stays
// resolved because resolving leaves a tombstone carrying its `at` (see nextTrouble). The Chess.com
// link comes, whole, from the side with the later `at`; when both sides' `last` name the same
// account (ignoring case) it takes the later of both sides' `through`, else it keeps its own.
// Puzzles: per puzzle, the side with the later `at` wins, but `solved` is true if either side's is,
// since it never goes back.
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
    const c = local.chesscom;
    const d = remote.chesscom;
    let chesscom = c ?? d;
    if (c && d) {
        const won = c.at >= d.at ? c : d;
        const same = c.last !== null && c.last.toLowerCase() === d.last?.toLowerCase();
        chesscom = { ...won, through: same ? (later(c.through, d.through) ?? null) : won.through };
    }
    const puzzles: Record<string, PuzzleMark> = { ...remote.puzzles };
    for (const [id, mine] of Object.entries(local.puzzles ?? {})) {
        const theirs = puzzles[id];
        const won = !theirs || mine.at >= theirs.at ? mine : theirs;
        puzzles[id] = { ...won, solved: mine.solved || theirs?.solved === true };
    }
    return stateOf(lines, lastOpened, repertoire, chesscom, puzzles);
}

// Whether the account-wide row (last opening, repertoire, Chess.com link) changed.
export function learnerChanged(prev: ProgressState, next: ProgressState): boolean {
    return (
        prev.lastOpened !== next.lastOpened ||
        prev.repertoire !== next.repertoire ||
        prev.chesscom !== next.chesscom
    );
}

// Keys whose progress changed between two states (for pushing only what changed).
export function changedKeys(prev: ProgressState, next: ProgressState): string[] {
    return Object.keys(next.lines).filter((k) => next.lines[k] !== prev.lines[k]);
}

// The same for puzzles, by puzzle id.
export function changedPuzzles(prev: ProgressState, next: ProgressState): string[] {
    return Object.entries(next.puzzles ?? {})
        .filter(([id, m]) => m !== prev.puzzles?.[id])
        .map(([id]) => id);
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
    queuePush(changedKeys(prev, next), learnerChanged(prev, next), changedPuzzles(prev, next));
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

export function recordPuzzle(result: PuzzleRef & { clean: boolean }): void {
    write((s) => withPuzzle(s, result, new Date()));
}

export function linkChessCom(username: string | null): void {
    write((s) => withChessCom(s, username, new Date()));
}

export function addGameHoles(spots: HoleSpot[], through: string): void {
    write((s) => withGameHoles(s, spots, through, new Date()));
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
        fromPuzzleRows,
        toPuzzleRow,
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
