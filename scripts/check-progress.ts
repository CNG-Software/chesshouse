// Gate for apps/web/lib/progress.ts: grading, FSRS scheduling, due ordering, and that
// unreadable storage starts fresh instead of crashing. Uses a fake clock and a memory store.
// The trouble-spot rules are also run against mutated copies of progress.ts, to prove each
// rule's test fails when the rule is broken.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as progress from "../apps/web/lib/progress";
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
import { buildVectors, renderVectors, rowsProblems, VECTORS_PATH } from "./gen-progress-vectors";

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
{
    // A junk line value (null, a number, an array) is dropped, so readers like troubleSpots,
    // which the Review page calls on every render, can't crash on it.
    const junk = parse(JSON.stringify({ version: 1, lines: { "a/x": null, "b/y": 7, "c/z": [] } }));
    let threw = false;
    try {
        progress.troubleSpots(junk);
    } catch {
        threw = true;
    }
    say(Object.keys(junk.lines).length === 0 && !threw, "junk line values are dropped on load");
}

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

// --- Trouble spots: the moves a learner keeps missing (docs/decisions/learning.md). ----------
// The suite takes the module, so the same tests also run against the mutants below.
type Progress = typeof progress;
type Result = [ok: boolean, msg: string];

function troubleSuite(p: Progress): Result[] {
    const out: Result[] = [];
    const check = (ok: boolean, msg: string) => void out.push([ok, msg]);
    const empty: ProgressState = { version: 1, lines: {} };
    const r = (ply: number, uci = "e2e4", san = "e4") => ({ ply, uci, san });
    const K = "a/x";
    const spot = (st: ProgressState, ply: number) => st.lines[K]?.trouble?.spots[ply];
    const iso = (ms: number) => at(ms).toISOString();

    // Recording and resolving.
    const s1 = p.withDrill(
        empty,
        K,
        { mistakes: 1, revealed: 0, missed: [r(4)], played: [r(0), r(2), r(4)] },
        t0,
    );
    const m1 = spot(s1, 4);
    check(
        m1?.misses === 1 &&
            m1.clean === 0 &&
            m1.at === t0.toISOString() &&
            p.troubleSpots(s1).length === 1,
        "trouble: a missed move becomes a trouble spot",
    );
    const s2 = p.withDrill(
        s1,
        K,
        { mistakes: 0, revealed: 1, missed: [r(4)], played: [r(4)] },
        at(day),
    );
    check(
        spot(s2, 4)?.misses === 2 && spot(s2, 4)?.at === iso(day),
        "trouble: missing it again counts one more miss",
    );
    const clean = { missed: [], played: [r(2), r(4)] };
    const c1 = p.withPractice(s2, K, clean, at(2 * day));
    const c2 = p.withPractice(c1, K, clean, at(3 * day));
    check(
        spot(c1, 4)?.clean === 1 &&
            p.troubleSpots(c1).length === 1 &&
            p.troubleSpots(c2).length === 0 &&
            c2.lines[K]?.trouble?.at === iso(3 * day),
        "trouble: two clean passes in a row resolve a spot",
    );
    const slip = p.withPractice(c1, K, { missed: [r(4)], played: [r(4)] }, at(3 * day));
    const after = p.withPractice(slip, K, clean, at(4 * day));
    check(
        spot(slip, 4)?.clean === 0 &&
            spot(slip, 4)?.misses === 3 &&
            spot(after, 4)?.clean === 1 &&
            p.troubleSpots(after).length === 1,
        "trouble: a miss between clean passes restarts the streak",
    );

    // Practice touches trouble only; a plain drill behaves as before.
    const fsrsPart = (st: ProgressState) => {
        const l = st.lines[K];
        return JSON.stringify([l?.card, l?.lastDrill, l?.learnedAt]);
    };
    check(
        fsrsPart(c1) === fsrsPart(s2) &&
            fsrsPart(slip) === fsrsPart(s2) &&
            p.dueKeys(c1, at(30 * day)).join() === p.dueKeys(s2, at(30 * day)).join(),
        "trouble: practice leaves the card, last drill and learned date untouched",
    );
    const plain = p.withDrill(empty, K, { mistakes: 1, revealed: 0 }, t0);
    const kept = p.withDrill(s2, K, { mistakes: 0, revealed: 0 }, at(2 * day));
    check(
        JSON.stringify(Object.keys(plain.lines[K]!)) ===
            JSON.stringify(["learnedAt", "card", "lastDrill"]) &&
            JSON.stringify(plain.lines[K]!.lastDrill) ===
                JSON.stringify({ at: t0.toISOString(), mistakes: 1, revealed: 0 }) &&
            kept.lines[K]?.trouble === s2.lines[K]?.trouble &&
            JSON.stringify(Object.keys(s1.lines[K]!.lastDrill!)) ===
                JSON.stringify(["at", "mistakes", "revealed"]),
        "trouble: a drill without move refs schedules as before and keeps the spots",
    );
    const fresh = p.withPractice(empty, K, { missed: [r(4)], played: [r(4)] }, t0);
    check(
        p.statusOf(fresh.lines[K], t0).kind === "new" &&
            fresh.lines[K]?.learnedAt === null &&
            spot(fresh, 4)?.misses === 1,
        "trouble: practice on an untouched line records the miss without scheduling it",
    );
    check(
        p.withPractice(empty, K, clean, t0) === empty &&
            p.withPractice(s2, K, { missed: [], played: [r(2)] }, t0) === s2 &&
            p.withoutTrouble(s2, K, 2, t0) === s2 &&
            p.changedKeys(s2, p.withPractice(s2, K, { missed: [], played: [r(2)] }, t0)).length ===
                0 &&
            p.changedKeys(s2, c1).join() === K,
        "trouble: a run that changes nothing returns the same state, so nothing is pushed",
    );

    // Lesson edits: a spot whose move changed is dropped, or restarts on a miss.
    const dropped = p.withoutTrouble(s2, K, 4, at(2 * day));
    const moved = p.withPractice(s2, K, { missed: [], played: [r(4, "d2d4", "d4")] }, at(2 * day));
    const remissed = p.withPractice(
        s2,
        K,
        { missed: [r(4, "d2d4", "d4")], played: [] },
        at(2 * day),
    );
    check(
        p.troubleSpots(dropped).length === 0 &&
            dropped.lines[K]?.trouble?.at === iso(2 * day) &&
            p.troubleSpots(moved).length === 0 &&
            spot(remissed, 4)?.misses === 1 &&
            spot(remissed, 4)?.uci === "d2d4",
        "trouble: a stale spot (its move changed in the lesson) is dropped",
    );

    // Ordering: most missed first, then most recently missed.
    const mark = (misses: number, ms: number) => ({
        uci: "e2e4",
        san: "e4",
        misses,
        clean: 0,
        at: iso(ms),
    });
    const many: ProgressState = {
        version: 1,
        lines: {
            "a/x": {
                ...p.withDrill(empty, "a/x", { mistakes: 0, revealed: 0 }, t0).lines["a/x"]!,
                trouble: { at: iso(0), spots: { "4": mark(3, 0) } },
            },
            "b/y": {
                learnedAt: null,
                card: null,
                lastDrill: null,
                trouble: {
                    at: iso(5 * day),
                    spots: { "2": mark(1, 5 * day), "6": mark(3, 2 * day) },
                },
            },
            "c/z": {
                learnedAt: null,
                card: null,
                lastDrill: null,
                trouble: { at: iso(0), spots: {} },
            },
        },
    };
    check(
        p
            .troubleSpots(many)
            .map((t) => `${t.key}:${t.ply}`)
            .join() === "b/y:6,a/x:4,b/y:2",
        "trouble: spots are listed most missed first, then most recent",
    );

    // Sync: the side with the later trouble.at wins, whole; resolved stays resolved.
    const older = s2; // spot at ply 4, trouble.at = day 1
    const resolved = c2; // resolved on another device at day 3 (a tombstone)
    const newerMiss = p.withPractice(
        s2,
        K,
        { missed: [r(6, "g1f3", "Nf3")], played: [] },
        at(5 * day),
    );
    check(
        p.troubleSpots(p.mergeProgress(resolved, older)).length === 0 &&
            p.troubleSpots(p.mergeProgress(older, resolved)).length === 0,
        "trouble: merge keeps a resolved spot resolved against an older device",
    );
    const mA = p.mergeProgress(resolved, newerMiss);
    const mB = p.mergeProgress(newerMiss, resolved);
    check(
        JSON.stringify(mA.lines[K]?.trouble) === JSON.stringify(newerMiss.lines[K]?.trouble) &&
            JSON.stringify(mB.lines[K]?.trouble) === JSON.stringify(newerMiss.lines[K]?.trouble) &&
            p.troubleSpots(p.mergeProgress(plain, older)).length === 1 &&
            p.troubleSpots(p.mergeProgress(older, plain)).length === 1 &&
            mA.lines[K]?.lastDrill?.at === resolved.lines[K]?.lastDrill?.at,
        "trouble: merge keeps the side with the later trouble.at, either way round",
    );

    // Untrusted data: the database and storage keep only well-formed trouble.
    const rows = Object.entries(s2.lines).map(([k, l]) => p.toRow(k, l));
    check(
        JSON.stringify(p.fromRows(rows, null).lines) === JSON.stringify(s2.lines) &&
            p.toRow(K, plain.lines[K]!).trouble === null &&
            !("trouble" in p.fromRows([p.toRow(K, plain.lines[K]!)], null).lines[K]!),
        "trouble: spots round-trip through database rows",
    );
    const good = mark(2, 0);
    const junkTrouble = [
        "nope",
        [good],
        { at: "never", spots: { "4": good } },
        { at: iso(0), spots: [good] },
        {
            at: iso(0),
            spots: {
                "4": good,
                x: good,
                "-1": good,
                "5": { ...good, misses: 0 },
                "6": { ...good, clean: 2 },
                "7": { ...good, uci: 3 },
                "8": { ...good, at: "later" },
                "9": null,
            },
        },
    ];
    const junkRows = p.fromRows(
        junkTrouble.map((trouble, i) => ({ ...p.toRow(`j/${i}`, plain.lines[K]!), trouble })),
        null,
    );
    const junkStore = p.parse(
        JSON.stringify({
            version: 1,
            lines: Object.fromEntries(
                junkTrouble.map((trouble, i) => [`j/${i}`, { ...plain.lines[K]!, trouble }]),
            ),
        }),
    );
    for (const [st, where] of [
        [junkRows, "database rows"],
        [junkStore, "storage"],
    ] as const) {
        check(
            [0, 1, 2, 3].every((i) => !("trouble" in st.lines[`j/${i}`]!)) &&
                p
                    .troubleSpots(st)
                    .map((t) => `${t.key}:${t.ply}`)
                    .join() === "j/4:4" &&
                st.lines["j/4"]?.card?.due === plain.lines[K]?.card?.due,
            `trouble: malformed trouble data from ${where} is dropped, the rest kept`,
        );
    }
    return out;
}

for (const [ok, msg] of troubleSuite(progress)) say(ok, msg);

// Parity vectors: the iOS app replays fixtures/progress-vectors.json against its Swift twin of
// these rules (apps/ios/CONTRACT.md), so the committed file must be what progress.ts does now.
const vectors = renderVectors(buildVectors(progress));
{
    let committed = "";
    try {
        committed = readFileSync(VECTORS_PATH, "utf8");
    } catch {
        // missing: reported as stale below
    }
    const sameVectors = (a: string) => a === vectors;
    say(
        sameVectors(committed),
        sameVectors(committed)
            ? "parity vectors match progress.ts"
            : "stale parity vectors: run pnpm vectors",
    );
    say(
        rowsProblems(JSON.parse(vectors)).length === 0,
        "every rows vector round-trips through fromRows",
    );
    // Break on purpose: a committed file with one altered expected value must read as stale,
    // through the same comparison as the real check.
    const doc = JSON.parse(committed || vectors) as { cases: { kind: string; expect: unknown }[] };
    const grade = doc.cases.find((c) => c.kind === "grade");
    if (grade) grade.expect = Number(grade.expect) + 1;
    const altered = renderVectors(doc as never);
    say(
        grade !== undefined && altered !== committed && !sameVectors(altered),
        "an altered parity vector is caught as stale",
    );
}

// Mutants: break one trouble rule in a copy of progress.ts; the named test must then fail.
// The copy sits in apps/web/node_modules so it resolves the same packages (and no build or
// typecheck sees it), and it is deleted afterwards.
{
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const source = readFileSync(join(root, "apps/web/lib/progress.ts"), "utf8").replace(
        'from "./progress-sync"',
        'from "../../lib/progress-sync"',
    );
    const dir = join(root, `apps/web/node_modules/.check-progress-${process.pid}`);
    const mutants: { rule: string; find: string; replace: string; test: string }[] = [
        {
            rule: "spots resolve after two clean passes",
            find: "clean >= RESOLVE_AFTER) delete",
            replace: "clean > RESOLVE_AFTER) delete",
            test: "two clean passes in a row resolve a spot",
        },
        {
            rule: "a miss restarts the clean streak",
            find: "misses, clean: 0, at };",
            replace: "misses, clean: old?.clean ?? 0, at };",
            test: "a miss between clean passes restarts the streak",
        },
        {
            rule: "a repeat miss counts",
            find: "const misses = (old?.uci === m.uci ? old.misses : 0) + 1;",
            replace: "const misses = 1;",
            test: "missing it again counts one more miss",
        },
        {
            rule: "practice never reschedules",
            find: "[key]: { ...(prev ?? BLANK_LINE), trouble } }",
            replace:
                "[key]: { ...withDrill(state, key, { mistakes: 0, revealed: 0 }, now).lines[key]!, trouble } }",
            test: "practice leaves the card, last drill and learned date untouched",
        },
        {
            rule: "merge keeps the later trouble.at",
            find: '(mine.trouble?.at ?? "") >= (theirs.trouble?.at ?? "")',
            replace: '(mine.trouble?.at ?? "") <= (theirs.trouble?.at ?? "")',
            test: "merge keeps the side with the later trouble.at, either way round",
        },
        {
            rule: "resolving the last spot leaves a tombstone",
            find: "return changed ? { at, spots } : prev;",
            replace:
                "return changed ? (Object.keys(spots).length ? { at, spots } : undefined) : prev;",
            test: "merge keeps a resolved spot resolved against an older device",
        },
        {
            rule: "a stale spot is dropped on a clean pass",
            find: "old.uci !== p.uci || clean >= RESOLVE_AFTER",
            replace: "clean >= RESOLVE_AFTER",
            test: "a stale spot (its move changed in the lesson) is dropped",
        },
        {
            rule: "malformed marks are dropped",
            find: "isCount(mark.misses, 1) &&",
            replace: "",
            test: "malformed trouble data from storage is dropped, the rest kept",
        },
    ];
    mkdirSync(dir, { recursive: true });
    try {
        for (const [i, m] of mutants.entries()) {
            const broken = source.replace(m.find, m.replace);
            if (broken === source) {
                say(false, `mutation "${m.rule}" did not apply`);
                continue;
            }
            const file = join(dir, `progress-${i}.ts`);
            writeFileSync(file, broken);
            const mod = (await import(file)) as Progress;
            const hit = troubleSuite(mod).find(([, msg]) => msg === `trouble: ${m.test}`);
            say(hit !== undefined && !hit[0], `breaking "${m.rule}" is caught`);
            // The vectors must pin the rule too, or the Swift twin could break it unnoticed.
            say(
                renderVectors(buildVectors(mod)) !== vectors,
                `breaking "${m.rule}" changes the parity vectors`,
            );
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

if (failed) {
    console.error("check-progress: FAILED");
    process.exit(1);
}
console.log("check-progress: ok");
