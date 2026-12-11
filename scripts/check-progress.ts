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
    changedKeys,
    fromRows,
    inRepertoire,
    learnerChanged,
    repertoireSlugs,
    withRepertoire,
    mergeProgress,
    toRow,
    Rating,
    type ProgressState,
} from "../apps/web/lib/progress";
import { continuation, pickLine } from "../apps/web/lib/repertoire-drill";
import { buildAll } from "../packages/openings/src/build";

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

// Account sync: browser and account progress merge line by line (docs/decisions/auth-accounts.md).
{
    const empty: ProgressState = { version: 1, lines: {} };
    const early = withDrill(withLearned(empty, "a/x", t0), "a/x", { mistakes: 0, revealed: 0 }, t0);
    const lateDrill = withDrill(early, "a/x", { mistakes: 2, revealed: 0 }, at(3 * day));

    const m1 = mergeProgress(early, lateDrill);
    say(m1.lines["a/x"]?.lastDrill?.mistakes === 2, "merge: the account's newer drill wins");
    const m2 = mergeProgress(lateDrill, early);
    say(m2.lines["a/x"]?.lastDrill?.mistakes === 2, "merge: the browser's newer drill wins");

    const learnedLater = withLearned(empty, "a/x", at(5 * day));
    const m3 = mergeProgress(learnedLater, early);
    say(
        m3.lines["a/x"]?.learnedAt === t0.toISOString() && m3.lines["a/x"]?.card !== null,
        "merge: learned on either side stays learned, and the drill schedule is kept",
    );

    const other = withLearned(empty, "b/y", t0);
    const m4 = mergeProgress(other, early);
    say(Boolean(m4.lines["a/x"] && m4.lines["b/y"]), "merge: lines on only one side are kept");

    const o1 = withOpened(empty, "ruy-lopez", t0);
    const o2 = withOpened(empty, "caro-kann-defense", at(day));
    say(
        mergeProgress(o1, o2).lastOpened?.slug === "caro-kann-defense" &&
            mergeProgress(o2, o1).lastOpened?.slug === "caro-kann-defense",
        "merge: the most recent opening studied wins",
    );

    const rows = Object.entries(lateDrill.lines).map(([k, p]) => toRow(k, p));
    const round = fromRows(rows, { slug: "ruy-lopez", at: t0.toISOString() });
    say(
        JSON.stringify(round.lines) === JSON.stringify(lateDrill.lines) &&
            round.lastOpened?.slug === "ruy-lopez",
        "progress round-trips through database rows",
    );
    const junk = fromRows(
        [null, 7, { line_key: 3 }, { line_key: "c/z", card: { due: "never" }, last_drill: {} }],
        { slug: 1 },
    );
    say(
        Object.keys(junk.lines).length === 1 &&
            junk.lines["c/z"]?.card === null &&
            junk.lastOpened === undefined,
        "junk rows from the database are ignored",
    );

    say(
        changedKeys(early, mergeProgress(early, other)).join() === "b/y",
        "only changed lines are pushed",
    );
}

// "My repertoire": starred openings, synced with tombstones so removals stick.
{
    const empty: ProgressState = { version: 1, lines: {} };
    const starred = withRepertoire(empty, "vienna-game", true, t0);
    say(inRepertoire(starred, "vienna-game"), "starring adds an opening to the repertoire");
    const unstarred = withRepertoire(starred, "vienna-game", false, at(day));
    say(
        !inRepertoire(unstarred, "vienna-game") && repertoireSlugs(unstarred).length === 0,
        "unstarring removes it",
    );
    say(
        parse(JSON.stringify(withRepertoire(starred, "caro-kann-defense", true, t0))).repertoire?.[
            "caro-kann-defense"
        ]?.on === true,
        "the repertoire round-trips through storage",
    );
    say(
        !inRepertoire(mergeProgress(starred, unstarred), "vienna-game") &&
            !inRepertoire(mergeProgress(unstarred, starred), "vienna-game"),
        "merge: a later removal beats an earlier star, on either side",
    );
    const restarred = withRepertoire(unstarred, "vienna-game", true, at(2 * day));
    say(
        inRepertoire(mergeProgress(unstarred, restarred), "vienna-game"),
        "merge: a later star beats an earlier removal",
    );
    const withLine = withLearned(starred, "a/x", t0);
    say(
        Object.keys(withRepertoire(withLine, "ruy-lopez", true, t0).lines).join() === "a/x",
        "starring leaves line progress untouched",
    );
    say(
        learnerChanged(starred, unstarred) && changedKeys(starred, unstarred).length === 0,
        "a star change syncs the learner row, not line rows",
    );
    const junkStore = parse(
        JSON.stringify({
            version: 1,
            lines: {},
            repertoire: { a: { on: "yes" }, b: 7, c: { on: true, at: "x" } },
        }),
    );
    const junkRows = fromRows([], null, [1, 2]);
    say(
        repertoireSlugs(junkStore).join() === "c" && junkRows.repertoire === undefined,
        "junk repertoire data is ignored",
    );
    say(
        fromRows([], null, { "ruy-lopez": { on: true, at: t0.toISOString() } }).repertoire?.[
            "ruy-lopez"
        ]?.on === true,
        "the repertoire round-trips through the database row",
    );
}

// --- Repertoire drill: which line the opponent picks, and which learner moves count. ---------
{
    const cands = [{ key: "a/due" }, { key: "a/new" }, { key: "a/later" }];
    let st: ProgressState = { version: 1, lines: {} };
    st = withDrill(st, "a/due", { mistakes: 0, revealed: 0 }, t0); // due again in days
    st = withDrill(st, "a/later", { mistakes: 0, revealed: 0 }, at(30 * day));
    const now = at(30 * day);
    // Weights: due 4, new 2, scheduled 1 (total 7). rand 0.5 -> 3.5 falls in the due line.
    say(pickLine(cands, st, now, () => 0.5)?.key === "a/due", "a due line is the likeliest pick");
    say(pickLine(cands, st, now, () => 0.99)?.key === "a/later", "a scheduled line still comes up");
    say(
        pickLine(cands, st, now, () => 0.1, "a/due")?.key !== "a/due",
        "the previous round's line is skipped when there is a choice",
    );
    say(
        pickLine([{ key: "a/due" }], st, now, () => 0.1, "a/due")?.key === "a/due",
        "a single line is still picked",
    );
    say(pickLine([], st, now, () => 0.1) === null, "no starred lines picks nothing");
    const shaky = withDrill(st, "a/later", { mistakes: 1, revealed: 0 }, now);
    say(
        pickLine([{ key: "a/new" }, { key: "a/later" }], shaky, now, () => 0.45)?.key === "a/later",
        "a line missed last time comes up more often",
    );

    const { openings } = buildAll();
    const white = openings
        .filter((o) => o.side === "white")
        .flatMap((o) => o.lines.map((line) => ({ key: `${o.slug}/${line.id}`, line })));
    const ownMovesOk = white.every((c) =>
        c.line.steps.every(
            (step, i) =>
                continuation(
                    white,
                    c.line.steps.slice(0, i).map((x) => x.uci),
                    step.uci,
                ) !== null,
        ),
    );
    say(ownMovesOk, "every starred line's own moves are accepted from the start");
    const italian = white.find((c) => c.key.startsWith("italian-game/"))!;
    const opening = italian.line.steps.slice(0, 4).map((x) => x.uci); // 1.e4 e5 2.Nf3 Nc6
    say(
        continuation(white, opening, "f1b5")?.key.startsWith("ruy-lopez/") === true,
        "3.Bb5 from an Italian round switches to a Ruy Lopez line",
    );
    say(continuation(white, opening, "a2a3") === null, "a move in no starred line is a mistake");
    const fake = (key: string, ucis: string[]) => ({
        key,
        line: { steps: ucis.map((uci) => ({ uci })) as never },
    });
    say(
        continuation(
            [fake("x/a", ["e2e4", "e7e5", "g1f3"]), fake("x/b", ["d2d4", "d7d5", "g1f3"])],
            ["e2e4", "d7d5"],
            "g1f3",
        ) === null,
        "a move only counts if the line also matches every move before it",
    );
    const onlyItalian = white.filter((c) => c.key.startsWith("italian-game/"));
    say(
        continuation(onlyItalian, opening, "f1b5") === null,
        "3.Bb5 is a mistake when the Ruy Lopez isn't starred",
    );
}

if (failed) {
    console.error("check-progress: FAILED");
    process.exit(1);
}
console.log("check-progress: ok");
