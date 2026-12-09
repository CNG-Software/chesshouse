// Gate for apps/web/lib/progress.ts: grading, FSRS scheduling, due ordering, and that
// unreadable storage starts fresh instead of crashing. Uses a fake clock and a memory store.
import {
    STORAGE_KEY,
    dueKeys,
    gradeFor,
    parse,
    readProgress,
    statusOf,
    withDrill,
    withLearned,
    withOpened,
    Rating,
    type ProgressState,
} from "../apps/web/lib/progress";

let failed = false;
const say = (ok: boolean, msg: string) => {
    if (!ok) failed = true;
    console.log(`${ok ? "  ok  " : "  FAIL"} ${msg}`);
};
const day = 24 * 60 * 60 * 1000;
const t0 = new Date("2026-03-01T09:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

console.log("check-progress");

say(gradeFor(0, 0) === Rating.Good, "clean drill grades Good");
say(gradeFor(1, 0) === Rating.Hard, "one mistake grades Hard");
say(gradeFor(2, 0) === Rating.Again, "two mistakes grade Again");
say(gradeFor(0, 1) === Rating.Again, "a revealed move grades Again");

let s: ProgressState = { version: 1, lines: {} };
say(statusOf(s.lines["a/x"], t0).kind === "new", "an untouched line is new");

s = withLearned(s, "a/x", t0);
say(s.lines["a/x"]?.learnedAt === t0.toISOString(), "learning a line records when");
say(statusOf(s.lines["a/x"], t0).kind === "new", "learned but never drilled is still new");

s = withDrill(s, "a/x", { mistakes: 0, revealed: 0 }, t0);
const first = statusOf(s.lines["a/x"], t0);
say(first.kind === "scheduled", "a clean first drill schedules the line in the future");
// FSRS keeps a new line in short learning steps first (minutes), then spaces it out by days.
say(dueKeys(s, at(60_000)).length === 0, "not due a minute later");
say(dueKeys(s, at(day)).includes("a/x"), "due again within a day while still being learned");

// Keep drilling cleanly: the interval must grow.
let prevGap = 0;
let grows = true;
let now = t0;
for (let i = 0; i < 4; i++) {
    const due = new Date(s.lines["a/x"]!.card!.due);
    now = due;
    say(dueKeys(s, now).includes("a/x"), `due on its review date (rep ${i + 1})`);
    s = withDrill(s, "a/x", { mistakes: 0, revealed: 0 }, now);
    const gap = new Date(s.lines["a/x"]!.card!.due).getTime() - now.getTime();
    if (gap <= prevGap) grows = false;
    prevGap = gap;
}
say(grows, `clean reviews keep spacing it out (last gap ${(prevGap / day).toFixed(1)} days)`);

// A failed review brings it back soon.
s = withDrill(s, "a/x", { mistakes: 3, revealed: 1 }, now);
const lapseGap = new Date(s.lines["a/x"]!.card!.due).getTime() - now.getTime();
say(lapseGap < day, "a failed review brings the line back within a day");
say(s.lines["a/x"]!.card!.lapses === 1, "the lapse is counted");

// Due ordering: most overdue first.
let q: ProgressState = { version: 1, lines: {} };
q = withDrill(q, "b/late", { mistakes: 2, revealed: 0 }, t0);
q = withDrill(q, "c/later", { mistakes: 2, revealed: 0 }, at(60_000));
say(
    JSON.stringify(dueKeys(q, at(30 * day))) === JSON.stringify(["b/late", "c/later"]),
    "due queue is ordered most overdue first",
);

// Storage: round trip, and junk never throws.
const mem = new Map<string, string>();
const store = {
    get: (k: string) => mem.get(k) ?? null,
    set: (k: string, v: string) => void mem.set(k, v),
};
mem.set(STORAGE_KEY, JSON.stringify(s));
const back = readProgress(store);
say(back.lines["a/x"]?.card?.lapses === 1, "progress round-trips through storage");
say(Object.keys(parse("{not json").lines).length === 0, "unreadable storage starts fresh");
say(
    Object.keys(parse(JSON.stringify({ version: 99, lines: { x: {} } })).lines).length === 0,
    "unknown version starts fresh",
);
say(Object.keys(parse(null).lines).length === 0, "no storage starts empty");

// "Continue" on the landing page: the last opening studied survives a round trip, and a
// malformed value is dropped rather than trusted.
const opened = withOpened(s, "caro-kann-defense", t0);
say(
    parse(JSON.stringify(opened)).lastOpened?.slug === "caro-kann-defense",
    "last opening is remembered",
);
say(
    parse(JSON.stringify({ ...opened, lastOpened: { slug: 7 } })).lastOpened === undefined,
    "a malformed last opening is ignored",
);
say(
    Object.keys(opened.lines).length === Object.keys(s.lines).length,
    "remembering it keeps line progress",
);

if (failed) {
    console.error("check-progress: FAILED");
    process.exit(1);
}
console.log("check-progress: ok");
