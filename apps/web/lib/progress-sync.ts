// Account sync for learner progress. PRIVATE to lib/progress.ts: nothing else imports this.
// localStorage stays the source the UI reads; this module mirrors it to Supabase while the
// learner is signed in. On sign-in it pulls the account's rows, merges them with the browser's
// progress (mergeProgress), saves the result on both sides, and from then on pushes each change.
// Pushes are batched, retried, and never block the UI.
import { onUserChange } from "./account";
import { getSupabase } from "./supabase/client";
import type { LineRow, ProgressState } from "./progress";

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
        if (id) void pullAndMerge(id);
    });
    window.addEventListener("online", () => schedule(0));
}

// Called by progress.ts after every local write.
export function queuePush(keys: string[], learnerChanged: boolean): void {
    if (!user) return;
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

// "Start over": delete the account's progress too, so the next sign-in doesn't bring it back.
export function clearRemote(): void {
    const id = user;
    if (!id) return;
    pendingKeys.clear();
    pendingLearner = false;
    void getSupabase()?.then(async (client) => {
        await client.from("line_progress").delete().eq("user_id", id);
        await client.from("learner").delete().eq("user_id", id);
    });
}
