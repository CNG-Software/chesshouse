// Account sync for learner progress. PRIVATE to lib/progress.ts: nothing else imports this.
// localStorage stays the source the UI reads; this module mirrors it to Supabase while the
// learner is signed in. On sign-in it pulls the account's rows, merges them with the browser's
// progress (mergeProgress), saves the result on both sides, and from then on pushes each change.
// Pushes are batched, retried, and never block the UI.
// Puzzles (public.puzzle_progress) sync on their own, below, so that nothing wrong there (a table
// that isn't there yet, say) ever holds up the lines.
import { onUserChange } from "./account";
import { getSupabase } from "./supabase/client";
import type { LineRow, ProgressState, PuzzleMark, PuzzleRow } from "./progress";

type Hooks = {
    read: () => ProgressState;
    replace: (next: ProgressState) => void; // save locally + notify, without pushing
    merge: (local: ProgressState, remote: ProgressState) => ProgressState;
    fromRows: (
        rows: unknown[],
        lastOpened: unknown,
        repertoire: unknown,
        chesscom: unknown,
    ) => ProgressState;
    toRow: (key: string, p: ProgressState["lines"][string]) => LineRow;
    fromPuzzleRows: (rows: unknown[]) => Record<string, PuzzleMark>;
    toPuzzleRow: (id: string, m: PuzzleMark) => PuzzleRow;
};

const PUSH_DELAY_MS = 800;
const RETRY_MS = 10_000;

let user: string | null = null;
let hooks: Hooks | null = null;
const pendingKeys = new Set<string>();
let pendingLearner = false;
let timer: ReturnType<typeof setTimeout> | null = null;

export function connectSync(h: Hooks): void {
    if (hooks) return;
    hooks = h;
    onUserChange((id) => {
        user = id;
        pendingKeys.clear();
        pendingLearner = false;
        startPuzzles(id);
        if (id) void pullAndMerge(id);
    });
    window.addEventListener("online", () => {
        schedule(0);
        schedulePuzzles(0);
    });
}

// Called by progress.ts after every local write.
export function queuePush(keys: string[], learnerChanged: boolean, puzzleIds: string[]): void {
    if (!user) return;
    queuePuzzles(puzzleIds);
    for (const k of keys) pendingKeys.add(k);
    if (learnerChanged) pendingLearner = true;
    schedule(PUSH_DELAY_MS);
}

function schedule(ms: number) {
    if (!user || (!pendingKeys.size && !pendingLearner)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void push(), ms);
}

async function pullAndMerge(id: string): Promise<void> {
    const client = await getSupabase();
    if (!client || !hooks || user !== id) return;
    const [lines, learner] = await Promise.all([
        client.from("line_progress").select("line_key, learned_at, card, last_drill, trouble"),
        client.from("learner").select("last_opened, repertoire, chesscom").maybeSingle(),
    ]);
    if (lines.error || learner.error || user !== id) {
        setTimeout(() => user === id && void pullAndMerge(id), RETRY_MS);
        return;
    }
    const remote = hooks.fromRows(
        lines.data ?? [],
        learner.data?.last_opened ?? null,
        learner.data?.repertoire ?? null,
        learner.data?.chesscom ?? null,
    );
    const merged = hooks.merge(hooks.read(), remote);
    hooks.replace(merged);
    // Push everything the account doesn't have yet (or has older).
    for (const [k, p] of Object.entries(merged.lines))
        if (JSON.stringify(p) !== JSON.stringify(remote.lines[k])) pendingKeys.add(k);
    if (
        (merged.lastOpened && merged.lastOpened.at !== remote.lastOpened?.at) ||
        JSON.stringify(merged.repertoire ?? {}) !== JSON.stringify(remote.repertoire ?? {}) ||
        JSON.stringify(merged.chesscom ?? null) !== JSON.stringify(remote.chesscom ?? null)
    )
        pendingLearner = true;
    schedule(0);
}

async function push(): Promise<void> {
    timer = null;
    const id = user;
    const client = await getSupabase();
    if (!client || !hooks || !id) return;
    const state = hooks.read();
    const keys = [...pendingKeys];
    const learnerToo = pendingLearner;
    pendingKeys.clear();
    pendingLearner = false;

    const now = new Date().toISOString();
    const rows = keys
        .filter((k) => state.lines[k])
        .map((k) => ({ ...hooks!.toRow(k, state.lines[k]!), user_id: id, updated_at: now }));
    const results = await Promise.all([
        rows.length ? client.from("line_progress").upsert(rows) : null,
        learnerToo
            ? client.from("learner").upsert({
                  user_id: id,
                  last_opened: state.lastOpened ?? null,
                  repertoire: state.repertoire ?? {},
                  // No key without a link, so neither the insert nor the update writes null
                  // (the server's trigger also never lets null replace a link).
                  ...(state.chesscom ? { chesscom: state.chesscom } : {}),
                  updated_at: now,
              })
            : null,
    ]);
    if (results.some((r) => r?.error) && user === id) {
        // Offline or a server hiccup: put it all back and try again later.
        for (const k of keys) pendingKeys.add(k);
        if (learnerToo) pendingLearner = true;
        schedule(RETRY_MS);
    }
}

// --- Puzzles --------------------------------------------------------------------------------------

const PUZZLE_PAGE = 1000; // Supabase's limit per request
const PUZZLE_CHUNK = 500;
const PUZZLE_RETRY_MAX_MS = 5 * 60_000;

// One signed-in stretch. Replaced whole when the user changes or starts over, so work still in
// flight for the old one finds `session !== s` and stops.
type PuzzleSession = {
    user: string;
    // Nothing is pushed before the account's puzzles are merged in. False again after a failed
    // push: by the time it's retried, another device may have saved newer marks.
    pulled: boolean;
    pending: Set<string>;
    busy: boolean;
    retryMs: number; // the next wait after a failure; 0 while all is well
    timer: ReturnType<typeof setTimeout> | null;
};
let session: PuzzleSession | null = null;

function startPuzzles(id: string | null): void {
    if (session?.timer) clearTimeout(session.timer);
    session = id
        ? { user: id, pulled: false, pending: new Set(), busy: false, retryMs: 0, timer: null }
        : null;
    schedulePuzzles(0);
}

function queuePuzzles(ids: string[]): void {
    if (!session || !ids.length) return;
    for (const id of ids) session.pending.add(id);
    // After a failure the retry already waiting carries these too; a new try doesn't rush it.
    if (!session.retryMs) schedulePuzzles(PUSH_DELAY_MS);
}

function schedulePuzzles(ms: number): void {
    const s = session;
    if (!s || s.busy || (s.pulled && !s.pending.size)) return;
    if (s.timer) clearTimeout(s.timer);
    s.timer = setTimeout(() => void syncPuzzles(s), ms);
}

async function syncPuzzles(s: PuzzleSession): Promise<void> {
    s.timer = null;
    s.busy = true;
    let ok = false;
    try {
        ok = (s.pulled || (await pullPuzzles(s))) && (await pushPuzzles(s));
    } catch {
        // Offline before the client loaded: retried below like any other failure.
        s.pulled = false;
    }
    s.busy = false;
    if (session !== s) return;
    s.retryMs = ok ? 0 : Math.min(s.retryMs * 2 || RETRY_MS, PUZZLE_RETRY_MAX_MS);
    schedulePuzzles(ok ? PUSH_DELAY_MS : s.retryMs);
}

// Reads every row, page by page (from the last id seen, so a row added meanwhile can't shift the
// pages), merges them in, and queues what the account doesn't have yet.
async function pullPuzzles(s: PuzzleSession): Promise<boolean> {
    const client = await getSupabase();
    if (!client || !hooks) return false;
    const rows: { puzzle_id: string }[] = [];
    for (;;) {
        const query = client
            .from("puzzle_progress")
            .select("puzzle_id, slug, solved, step, due, at")
            .order("puzzle_id")
            .limit(PUZZLE_PAGE);
        const last = rows.at(-1)?.puzzle_id;
        const page = await (last === undefined ? query : query.gt("puzzle_id", last));
        if (page.error || session !== s) return false;
        rows.push(...page.data);
        if (page.data.length < PUZZLE_PAGE) break;
    }
    const remote = hooks.fromPuzzleRows(rows);
    const merged = hooks.merge(hooks.read(), { version: 1, lines: {}, puzzles: remote });
    hooks.replace(merged);
    s.pending.clear(); // the comparison below finds everything still to push
    for (const [id, m] of Object.entries(merged.puzzles ?? {}))
        if (JSON.stringify(m) !== JSON.stringify(remote[id])) s.pending.add(id);
    s.pulled = true;
    return true;
}

async function pushPuzzles(s: PuzzleSession): Promise<boolean> {
    const client = await getSupabase();
    if (!client || !hooks) return false;
    while (s.pending.size) {
        if (session !== s) return false;
        const ids = [...s.pending].slice(0, PUZZLE_CHUNK);
        for (const id of ids) s.pending.delete(id); // a try made during the request queues again
        const { puzzles = {} } = hooks.read();
        const now = new Date().toISOString();
        const rows = ids
            .filter((id) => puzzles[id])
            .map((id) => ({
                ...hooks!.toPuzzleRow(id, puzzles[id]!),
                user_id: s.user,
                updated_at: now,
            }));
        if (!rows.length) continue;
        const { error } = await client.from("puzzle_progress").upsert(rows);
        if (error) {
            for (const id of ids) s.pending.add(id);
            s.pulled = false;
            return false;
        }
    }
    return true;
}

// "Start over": delete the account's progress too, so the next sign-in doesn't bring it back.
export function clearRemote(): void {
    const id = user;
    if (!id) return;
    pendingKeys.clear();
    pendingLearner = false;
    // A fresh puzzle session: a pull still in flight can't bring the old marks back, and new ones
    // wait until the delete is through.
    startPuzzles(id);
    const s = session!;
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    s.pulled = true;
    s.busy = true;
    void getSupabase()
        ?.then(async (client) => {
            await client.from("line_progress").delete().eq("user_id", id);
            await client.from("learner").delete().eq("user_id", id);
            await client.from("puzzle_progress").delete().eq("user_id", id);
        })
        .finally(() => {
            s.busy = false;
            if (session === s) schedulePuzzles(PUSH_DELAY_MS);
        });
}
