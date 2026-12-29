// Gate for apps/web/lib/progress.ts: grading, FSRS scheduling, due ordering, and that
// unreadable storage starts fresh instead of crashing. Uses a fake clock and a memory store.
// "Your games" (apps/web/lib/game-insights.ts and its progress.ts writers) is checked against a
// sample book and the real one. The trouble-spot, puzzle and "Your games" rules also run against
// mutated copies of progress.ts and game-insights.ts, to prove each rule's test fails when the
// rule is broken. So are the game viewer's rules (components/games/judgements.ts, neighbours.ts).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as progress from "../apps/web/lib/progress";
import * as insights from "../apps/web/lib/game-insights";
import type { BookLine, GameVerdict } from "../apps/web/lib/game-insights";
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
import { placement, replay } from "../apps/web/lib/game-replay";
import * as judging from "../apps/web/components/games/judgements";
import * as sides from "../apps/web/components/games/neighbours";
import { buildAll } from "../packages/openings/src/build";
import {
    analysis,
    buildVectors,
    fenAfter,
    namesMap,
    renderVectors,
    rowsProblems,
    RECORD_CASES,
    REPLAY_GAMES,
    SAMPLE_BOOK,
    SAMPLE_PGNS,
    sampleGame,
    sampleGames,
    VECTORS_PATH,
    type Analysis,
} from "./gen-progress-vectors";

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

// --- Opening puzzles (docs/decisions/learning.md): a missed one returns after a day, then three.
// Also run against the mutants below. The clock starts on 1 March at 09:00 UTC.
function puzzleSuite(p: Progress): Result[] {
    const out: Result[] = [];
    const check = (ok: boolean, msg: string) => void out.push([ok, `puzzles: ${msg}`]);
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const empty: ProgressState = { version: 1, lines: {} };
    const MAR = (d: number, time = "09:00:00.000") => `2026-03-0${d}T${time}Z`;
    const go = (st: ProgressState, clean: boolean, when: string, id = "p1", slug = "a") =>
        p.withPuzzle(st, { id, slug, clean }, new Date(when));
    const marked = (st: ProgressState, solved: boolean, step: number, due: string | null) => {
        const m = st.puzzles?.p1;
        return m?.solved === solved && m.step === step && m.due === due;
    };
    const ids = (refs: { id: string }[]) => refs.map((x) => x.id).join(" ");

    // One puzzle's way back.
    const solved = go(empty, true, MAR(1));
    check(
        same(solved.puzzles, {
            p1: { slug: "a", at: MAR(1), solved: true, step: 0, due: null },
        }),
        "a clean first solve is solved, with nothing scheduled",
    );
    const missed = go(empty, false, MAR(1));
    check(marked(missed, false, 1, MAR(2)), "a miss returns a day later");
    check(
        go(missed, true, MAR(1, "09:01:00.000")) === missed &&
            go(missed, true, MAR(2, "08:59:59.999")) === missed,
        "a clean solve before it's due changes nothing",
    );
    const again = go(missed, true, MAR(2));
    check(marked(again, true, 2, MAR(5)), "solved when due, it returns once more three days later");
    check(marked(go(again, true, MAR(5)), true, 0, null), "a second clean solve clears it");
    check(
        marked(go(again, false, MAR(5)), true, 1, MAR(6)),
        "a miss on the second return starts it over",
    );
    const slipped = go(solved, false, MAR(3));
    check(marked(slipped, true, 1, MAR(4)), "a solved puzzle stays solved when missed later");
    const both = go(withLearned(missed, "a/x", t0), true, MAR(1), "p2");
    check(
        both.lines["a/x"] !== undefined && ids(p.duePuzzles(both, new Date(MAR(2)))) === "p1",
        "a try keeps the lines and the other puzzles",
    );

    // What's due, the counts, and what to play next. On 2 March at 12:00: m2 (missed at 09:00),
    // m3 and M4 (both at 10:00) are due, m1 (missed on the 2nd) is waiting, s1 is solved.
    let st = go(empty, false, MAR(1, "10:00:00.000"), "m3", "a");
    st = go(st, false, MAR(1, "10:00:00.000"), "M4", "b");
    st = go(st, false, MAR(1), "m2", "b");
    st = go(st, false, MAR(2), "m1", "a");
    st = go(st, true, MAR(1), "s1", "a");
    const noon = new Date(MAR(2, "12:00:00.000"));
    check(
        same(p.duePuzzles(st, noon), [
            { id: "m2", slug: "b" },
            { id: "M4", slug: "b" },
            { id: "m3", slug: "a" },
        ]),
        "most overdue first, then by id",
    );
    check(
        ids(p.duePuzzles(st, new Date(MAR(2)))) === "m2" &&
            ids(p.duePuzzles(st, new Date(MAR(2, "08:59:59.999")))) === "",
        "a puzzle is due exactly on its date, not before",
    );
    check(
        same(p.puzzleCounts(st, ["s1", "m1", "m2", "m3", "n1", "n2"], noon), {
            total: 6,
            solved: 1,
            tried: 4,
            due: 2,
            waiting: 1,
        }),
        "a set's counts: total, solved, tried, due, waiting",
    );
    const setA = { slug: "a", ids: ["n1", "s1", "m1", "n2", "m3", "n3"] };
    const setB = { slug: "b", ids: ["o1", "m2", "M4"] };
    const setC = { slug: "c", ids: ["q1", "q2"] };
    check(
        ids(p.pickPuzzles(st, [setA], noon, Infinity)) === "m3 n1 n2 n3",
        "one opening: due, then never tried; solved and waiting ones are left out",
    );
    check(
        ids(p.pickPuzzles(st, [setA, setB, setC], noon, Infinity)) ===
            "m2 M4 m3 q1 o1 n1 q2 n2 n3" &&
            ids(p.pickPuzzles(st, [setA, setB, setC], noon, 5)) === "m2 M4 m3 q1 o1" &&
            ids(p.pickPuzzles(st, [setA, setB, setC], noon, 2)) === "m2 M4",
        "a mix takes the due ones, then one from each opening in turn, up to its size",
    );
    // Twelve openings, two puzzles each: the first mix of ten stops at the tenth opening, so the
    // second starts with the last two, then comes back to the first eight.
    const twelve = [..."abcdefghijkl"].map((slug) => ({ slug, ids: [`${slug}1`, `${slug}2`] }));
    const mix = (state: ProgressState) => p.pickPuzzles(state, twelve, noon, 10);
    const afterMix = mix(empty).reduce(
        (state, ref) => p.withPuzzle(state, { ...ref, clean: true }, noon),
        empty,
    );
    check(
        ids(mix(empty)) === "a1 b1 c1 d1 e1 f1 g1 h1 i1 j1" &&
            ids(mix(afterMix)) === "k1 l1 a2 b2 c2 d2 e2 f2 g2 h2",
        "a mix starts with the openings tried least, so it reaches them all",
    );
    check(
        same(p.pickPuzzles(st, [setC], noon, 1), [{ id: "q1", slug: "c" }]),
        "due puzzles of other openings aren't picked",
    );

    // Merging devices, and what is pushed.
    const mergedMark = (a: ProgressState, b: ProgressState) => p.mergeProgress(a, b).puzzles?.p1;
    check(
        mergedMark(missed, again)?.step === 2 && mergedMark(again, missed)?.step === 2,
        "merge: the later try wins, either way round",
    );
    check(
        mergedMark(solved, missed)?.step === 0 && mergedMark(missed, solved)?.step === 1,
        "merge: equal times keep this device's mark",
    );
    const missedLater = go(empty, false, MAR(3));
    check(
        [mergedMark(solved, missedLater), mergedMark(missedLater, solved)].every((m) =>
            same(m, { slug: "a", at: MAR(3), solved: true, step: 1, due: MAR(4) }),
        ),
        "merge: solved on either side stays solved, whichever try is later",
    );
    check(
        same(p.mergeProgress(missed, empty).puzzles, missed.puzzles) &&
            same(p.mergeProgress(empty, missed).puzzles, missed.puzzles) &&
            !("puzzles" in p.mergeProgress(empty, empty)),
        "merge: a side without puzzles never removes any",
    );
    check(
        p.changedPuzzles(missed, both).join() === "p2" &&
            p.changedPuzzles(both, both).length === 0 &&
            p.changedKeys(missed, go(missed, true, MAR(2))).length === 0 &&
            !p.learnerChanged(missed, again),
        "only changed puzzles are pushed, and no lines",
    );

    // Storage and database rows.
    check(
        same(p.parse(JSON.stringify(st)).puzzles, st.puzzles),
        "marks round-trip through storage",
    );
    const asPostgres = Object.entries(st.puzzles!).map(([id, m]) => {
        const row = p.toPuzzleRow(id, m);
        const pg = (d: string) => d.replace(".000Z", "+00:00");
        return { ...row, at: pg(row.at), due: row.due && pg(row.due) };
    });
    check(
        asPostgres[0]!.at === "2026-03-01T10:00:00+00:00" &&
            same(p.fromPuzzleRows(asPostgres), st.puzzles),
        "rows with Postgres dates read back as the same marks, so nothing is pushed again",
    );
    const good = { slug: "a", at: MAR(1), solved: false, step: 1, due: MAR(2) };
    const junk: Record<string, unknown> = {
        ok: good,
        noDue: { ...good, due: null },
        dueAtRest: { ...good, step: 0 },
        step: { ...good, step: 3 },
        solved: { ...good, solved: 1 },
        slug: { ...good, slug: "" },
        at: { ...good, at: "5" },
        none: null,
    };
    check(
        same(p.parse(JSON.stringify({ ...empty, puzzles: junk })).puzzles, { ok: good }) &&
            same(
                p.fromPuzzleRows([
                    null,
                    3,
                    good,
                    ...Object.entries(junk).map(([id, m]) => ({ puzzle_id: id, ...(m as object) })),
                ]),
                { ok: good },
            ),
        "malformed marks are dropped from storage and from rows",
    );
    return out;
}

for (const [ok, msg] of puzzleSuite(progress)) say(ok, msg);

// --- "Your games": Chess.com games against our lines (lib/game-insights.ts), and the holes they
// add as trouble spots (progress.ts). Also run against the mutants below.
type Insights = typeof insights;

function gamesSuite(p: Progress, g: Insights): Result[] {
    const out: Result[] = [];
    const check = (ok: boolean, msg: string) => void out.push([ok, `games: ${msg}`]);
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const iso = (ms: number) => at(ms).toISOString();
    const empty: ProgressState = { version: 1, lines: {} };

    // Movetext: SAN only.
    check(
        same(
            g.movetext(SAMPLE_PGNS[0]!.pgn),
            "e4 e5 Nf3 d6 Bc4 Bg4 O-O Nc6 Nc3 g6 Nxe5 Bxd1 Bxf7 Ke7 Nd5".split(" "),
        ) &&
            same(
                g.movetext(SAMPLE_PGNS[1]!.pgn),
                "e4 d5 exd5 c6 dxc6 e5 cxb7 Bc5 bxa8=Q Qh4 Qxb8 Qxf2".split(" "),
            ),
        "movetext reads a Chess.com PGN: clocks, NAGs, variations, + # and the result dropped",
    );
    check(
        same(g.movetext("1.e4 e5 2.Nf3 2...Nc6 3. Bb5!? (3. Bc4 (3. d4)) a6?! 1/2-1/2"), [
            "e4",
            "e5",
            "Nf3",
            "Nc6",
            "Bb5",
            "a6",
        ]) && g.movetext('[Event "x"]\n\n*').length === 0,
        "movetext handles stuck move numbers, nested variations and an empty game",
    );
    check(
        g.resultOf("win") === "win" &&
            g.resultOf("repetition") === "draw" &&
            g.resultOf("timevsinsufficient") === "draw" &&
            g.resultOf("checkmated") === "loss" &&
            g.resultOf("abandoned") === "loss",
        "Chess.com result codes read as win, draw or loss",
    );

    // Verdicts against the sample book.
    const book = SAMPLE_BOOK;
    const v = (color: "white" | "black", moves: string) =>
        g.verdict(sampleGame("x", iso(0), color, "loss", moves), book);
    const where = (x: GameVerdict) =>
        [x.slug, x.lineKey, x.leftPly, x.leftBy, x.played, x.expected].join();
    check(
        v("black", "e4 e5 Nf3 Nc6 Bc4").slug === undefined &&
            v("white", "e4 e5 Nf3 Nc6 Nc3").slug === undefined &&
            v("white", "").slug === undefined,
        "a game as the other colour, or short of the opening, is not ours",
    );
    check(
        where(v("white", "e4 e5 Nf3 Nc6 Bc4 Be7")) ===
            "italian-game,italian-game/main,5,opponent,Be7,Bc5",
        "a game that reaches exactly familyPly belongs; the first tied line is kept",
    );
    check(
        where(v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4")) ===
            "italian-game,italian-game/main,8,you,d4,d3" &&
            where(v("black", "e4 c6 d4 d5 e5 c5")) ===
                "caro-kann-defense,caro-kann-defense/advance,5,you,c5,Bf5",
        "the learner's own exit is found, as White and as Black",
    );
    check(
        where(v("white", "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7")) ===
            "italian-game,italian-game/two-knights,,,," &&
            where(v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3")) === "italian-game,italian-game/main,,,,",
        "an opponent move a sideline covers stays in book; a game ending in the line has no exit",
    );
    check(
        where(v("white", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 d6 d4 exd4 cxd4 Bb4+ Nc3")) ===
            "italian-game,italian-game/pianissimo,12,you,Nc3,Bd2",
        "a check sign doesn't break the match",
    );

    // Summary and new spots from the sample games.
    const verdicts = sampleGames().map((x) => g.verdict(x, book));
    const sum = g.summarise(verdicts, book);
    const italian = sum.openings[0];
    check(
        sum.total === 19 &&
            sum.outside === 2 &&
            sum.openings.map((o) => o.slug).join() ===
                "italian-game,caro-kann-defense,scotch-game" &&
            italian?.games === 12 &&
            italian.losses === 5 &&
            same(italian.recent, { games: 10, losses: 3 }),
        "summarise counts per opening, most losses first, the last ten games apart",
    );
    check(
        same(
            italian?.holes.map((h) => [h.lineKey, h.ply, h.playedSan, h.count, h.losses]),
            [
                ["italian-game/main", 8, "Ng5", 4, 3],
                ["italian-game/philidor", 4, "Bc4", 2, 1],
                ["italian-game/main", 6, "O-O", 1, 0],
            ],
        ) &&
            same(
                italian?.opponentExits.map((e) => [e.ply, e.playedSan, e.count]),
                [
                    [5, "Be7", 2],
                    [5, "h6", 1],
                ],
            ),
        "holes are the learner's own exits; opponent exits are listed apart",
    );
    const all = g.newHoleSpots(verdicts, book, null);
    const late = g.newHoleSpots(verdicts, book, "2026-11-10T12:00:00.000Z");
    check(
        all.length === 8 &&
            all.every((s) => s.ply !== 5 || s.key.startsWith("caro")) &&
            all.every((s) => s.ply !== 6) &&
            same(all[0], { key: "italian-game/main", ply: 8, uci: "d2d3", san: "d3" }),
        "new spots: repeated holes only, oldest game first, our move as the mark",
    );
    check(
        late.length === 3 &&
            g.newHoleSpots(verdicts, book, "2026-12-01T00:00:00.000Z").length === 0,
        "new spots: only games after `through`",
    );

    // Progress: the link and its holes.
    const linked = p.withChessCom(p.withLearned(empty, "a/x", at(0)), "  Learner ", at(0));
    check(
        same(linked.chesscom, {
            username: "Learner",
            at: iso(0),
            through: null,
            last: "Learner",
        }) &&
            p.learnerChanged(empty, linked) &&
            p.withChessCom(linked, " ", at(1)).chesscom?.username === null,
        "linking trims the username; a blank one unlinks; the learner row syncs",
    );
    const spot = { key: "a/x", ply: 2, uci: "g1f3", san: "Nf3" };
    const holed = p.withGameHoles(linked, [spot, spot], iso(day), at(day));
    check(
        holed.lines["a/x"]?.trouble?.spots[2]?.misses === 2 &&
            holed.lines["a/x"]?.card === null &&
            same(holed.chesscom, {
                username: "Learner",
                at: iso(0),
                through: iso(day),
                last: "Learner",
            }) &&
            p.withGameHoles(empty, [spot], iso(day), at(day)) === empty,
        "each hole is one miss, `through` moves on, and nothing happens unlinked",
    );
    const carded = p.withDrill(empty, "c/w", { mistakes: 0, revealed: 0 }, at(0)).lines["c/w"]!;
    const fresh = p.withChessCom(
        {
            ...p.withRepertoire(empty, "s", true, at(0)),
            lines: { "c/w": { ...carded, learnedAt: null } },
        },
        "x",
        at(0),
    );
    const picky = p.withGameHoles(
        fresh,
        [
            { ...spot, key: "s/y" },
            { ...spot, key: "b/z" },
            { ...spot, key: "c/w" },
        ],
        iso(day),
        at(day),
    );
    check(
        picky.lines["s/y"]?.trouble?.spots[2]?.misses === 1 &&
            picky.lines["b/z"] === undefined &&
            picky.lines["c/w"]?.trouble?.spots[2]?.misses === 1 &&
            picky.chesscom?.through === iso(day),
        "only studied lines or starred openings get spots; `through` still moves on",
    );
    const again = p.withGameHoles(holed, [], iso(0), at(2 * day));
    check(
        again === holed &&
            p.withChessCom(holed, "LEARNER", at(2 * day)).chesscom?.through === iso(day) &&
            p.withChessCom(holed, "someone", at(2 * day)).chesscom?.through === null,
        "`through` never goes back; it survives relinking the same name, not another",
    );
    const unlinked = p.withChessCom(holed, null, at(2 * day));
    check(
        unlinked.chesscom?.username === null &&
            unlinked.chesscom.through === iso(day) &&
            unlinked.chesscom.last === "Learner" &&
            p.withChessCom(unlinked, " learner", at(3 * day)).chesscom?.through === iso(day) &&
            p.withChessCom(unlinked, "someone", at(3 * day)).chesscom?.through === null,
        "an unlink keeps `through`; relinking the same name after it keeps it, another resets",
    );
    const other = p.withGameHoles(p.withChessCom(empty, "Other", at(day)), [], iso(0), at(day));
    const mine = p.withGameHoles(p.withChessCom(empty, "LEARNER", at(day)), [], iso(0), at(day));
    const m1 = p.mergeProgress(holed, mine);
    const m2 = p.mergeProgress(mine, holed);
    check(
        m1.chesscom?.username === "LEARNER" &&
            same(m1.chesscom, m2.chesscom) &&
            m1.chesscom?.through === iso(day),
        "merge keeps the later link with the later `through`, either way round",
    );
    const m3 = p.mergeProgress(holed, other);
    const m4 = p.mergeProgress(other, holed);
    check(
        m3.chesscom?.username === "Other" &&
            same(m3.chesscom, m4.chesscom) &&
            m3.chesscom?.through === iso(0),
        "merge of two accounts keeps the later link's own `through`",
    );
    const stored = p.parse(JSON.stringify({ ...holed, chesscom: { ...holed.chesscom } }));
    const junk = p.parse(JSON.stringify({ ...holed, chesscom: { username: 7, at: iso(0) } }));
    const rowsBack = p.fromRows([], null, null, holed.chesscom);
    check(
        same(stored.chesscom, holed.chesscom) &&
            junk.chesscom === undefined &&
            same(rowsBack.chesscom, holed.chesscom) &&
            p.fromRows([], null, null, { at: "x", username: null }).chesscom === undefined &&
            p.parse(JSON.stringify({ ...holed, chesscom: { ...holed.chesscom, last: 3 } }))
                .chesscom === undefined &&
            p.fromRows([], null, null, { username: "x", at: iso(0) }).chesscom?.last === "x",
        "the link round-trips through storage and the learner row; junk is dropped",
    );

    // The record: the samples' answers, worked out by hand as "family, colour" (best, worst).
    const record = (name: string) => g.record(RECORD_CASES.find((c) => c.name === name)!.games);
    const ends = (name: string) => {
        const { best, worst } = record(name);
        return [best, worst].map((o) => o && `${o.family}, ${o.color}`);
    };
    const none = { games: 0, wins: 0, draws: 0, losses: 0 };
    check(
        same(g.record([]), { all: none, white: none, black: none, best: null, worst: null }),
        "record: no games",
    );
    const unnamed = record("games without a name count in the totals only");
    check(
        same(unnamed.all, { games: 12, wins: 4, draws: 3, losses: 5 }) &&
            same(unnamed.white, { games: 6, wins: 4, draws: 1, losses: 1 }) &&
            same(unnamed.black, { games: 6, wins: 0, draws: 2, losses: 4 }) &&
            unnamed.best === null &&
            unnamed.worst === null,
        "record: games without a name count in the totals only",
    );
    for (const [name, best, worst] of [
        ["four games are too few, five are enough", "Italian Game, white", "French Defense, black"],
        ["a draw counts half", "Slav Defense, black", "Ruy Lopez, white"],
        [
            "one family with each colour is two openings",
            "Sicilian Defense, white",
            "Sicilian Defense, black",
        ],
        ["equal scores go to more games", "Vienna Game, white", "Scotch Game, white"],
        [
            "equal scores and games go to the first name, then White",
            "English Opening, white",
            "Dutch Defense, white",
        ],
    ] as const)
        check(same(ends(name), [best, worst]), `record: ${name}`);
    check(
        same(ends("one opening with enough games is neither best nor worst"), [null, null]) &&
            same(ends("two openings with equal scores: neither best nor worst"), [null, null]),
        "record: no best or worst from one opening, or from equal scores",
    );
    return out;
}

for (const [ok, msg] of gamesSuite(progress, insights)) say(ok, msg);

// Every line of every real opening, played as a game, follows our book to its end; changing its
// last move (the learner's) is found as the learner's exit at that ply.
{
    const { openings } = buildAll();
    const book: BookLine[] = openings.flatMap((o) =>
        o.lines.map((line) => ({
            key: `${o.slug}/${line.id}`,
            slug: o.slug,
            opening: o.name,
            side: o.side,
            kind: line.kind,
            familyPly: line.familyPly,
            sans: line.steps.map((s) => s.san.replace(/[+#]/g, "")),
            ucis: line.steps.map((s) => s.uci),
        })),
    );
    const wrong: string[] = [];
    for (const l of book) {
        const game = (sans: string[]) =>
            insights.verdict({ id: l.key, endTime: "", color: l.side, result: "loss", sans }, book);
        const full = game(l.sans);
        const ownBook = full.lineKey
            ? book
                  .find((x) => x.key === full.lineKey)!
                  .sans.slice(0, l.sans.length)
                  .join()
            : "";
        const last = game([...l.sans.slice(0, -1), "Zz9"]);
        if (
            full.leftPly !== undefined ||
            ownBook !== l.sans.join() ||
            last.leftPly !== l.sans.length - 1 ||
            last.leftBy !== "you"
        )
            wrong.push(l.key);
    }
    say(
        wrong.length === 0,
        `every real line read as a game stays in book; its last move changed is the learner's exit${
            wrong.length ? ` (${wrong.join(", ")})` : ""
        }`,
    );
}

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

// Mutants: break one rule in a copy of progress.ts or game-insights.ts; the named test must then
// fail. The copy sits in apps/web/node_modules so it resolves the same packages (and no build or
// typecheck sees it), and it is deleted afterwards.
{
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const sources = {
        progress: readFileSync(join(root, "apps/web/lib/progress.ts"), "utf8")
            .replace('from "./progress-sync"', 'from "../../lib/progress-sync"')
            .replace('from "./game-insights"', 'from "../../lib/game-insights"'),
        insights: readFileSync(join(root, "apps/web/lib/game-insights.ts"), "utf8"),
    };
    const dir = join(root, `apps/web/node_modules/.check-progress-${process.pid}`);
    type Mutant = {
        file?: keyof typeof sources; // progress unless said
        rule: string;
        find: string;
        replace: string;
        test: string; // the suite's message, "trouble: …", "games: …" or "puzzles: …"
    };
    const mutants: Mutant[] = [
        {
            rule: "spots resolve after two clean passes",
            find: "clean >= RESOLVE_AFTER) delete",
            replace: "clean > RESOLVE_AFTER) delete",
            test: "trouble: two clean passes in a row resolve a spot",
        },
        {
            rule: "a miss restarts the clean streak",
            find: "misses, clean: 0, at };",
            replace: "misses, clean: old?.clean ?? 0, at };",
            test: "trouble: a miss between clean passes restarts the streak",
        },
        {
            rule: "a repeat miss counts",
            find: "const misses = (old?.uci === m.uci ? old.misses : 0) + 1;",
            replace: "const misses = 1;",
            test: "trouble: missing it again counts one more miss",
        },
        {
            rule: "practice never reschedules",
            find: "[key]: { ...(prev ?? BLANK_LINE), trouble } }",
            replace:
                "[key]: { ...withDrill(state, key, { mistakes: 0, revealed: 0 }, now).lines[key]!, trouble } }",
            test: "trouble: practice leaves the card, last drill and learned date untouched",
        },
        {
            rule: "merge keeps the later trouble.at",
            find: '(mine.trouble?.at ?? "") >= (theirs.trouble?.at ?? "")',
            replace: '(mine.trouble?.at ?? "") <= (theirs.trouble?.at ?? "")',
            test: "trouble: merge keeps the side with the later trouble.at, either way round",
        },
        {
            rule: "resolving the last spot leaves a tombstone",
            find: "return changed ? { at, spots } : prev;",
            replace:
                "return changed ? (Object.keys(spots).length ? { at, spots } : undefined) : prev;",
            test: "trouble: merge keeps a resolved spot resolved against an older device",
        },
        {
            rule: "a stale spot is dropped on a clean pass",
            find: "old.uci !== p.uci || clean >= RESOLVE_AFTER",
            replace: "clean >= RESOLVE_AFTER",
            test: "trouble: a stale spot (its move changed in the lesson) is dropped",
        },
        {
            rule: "malformed marks are dropped",
            find: "isCount(mark.misses, 1) &&",
            replace: "",
            test: "trouble: malformed trouble data from storage is dropped, the rest kept",
        },
        {
            file: "insights",
            rule: "a game belongs once it reaches familyPly",
            find: "matched[i]! >= Math.max(1, l.familyPly)",
            replace: "matched[i]! > Math.max(1, l.familyPly)",
            test: "games: a game that reaches exactly familyPly belongs; the first tied line is kept",
        },
        {
            rule: "only studied lines get spots",
            find: "if (!studied(spot.key)) continue;",
            replace: "",
            test: "games: only studied lines or starred openings get spots; `through` still moves on",
        },
        {
            rule: "a card alone makes a line studied",
            find: "Boolean(line?.learnedAt || line?.card)",
            replace: "Boolean(line?.learnedAt)",
            test: "games: only studied lines or starred openings get spots; `through` still moves on",
        },
        {
            file: "insights",
            rule: "movetext leaves no check sign in",
            find: 'const san = bare(token.replace(/^\\d*\\.+/, ""));',
            replace: 'const san = token.replace(/^\\d*\\.+/, "");',
            test: "games: movetext reads a Chess.com PGN: clocks, NAGs, variations, + # and the result dropped",
        },
        {
            file: "insights",
            rule: "check signs are dropped",
            find: 'san.replace(/[+#!?]/g, "")',
            replace: 'san.replace(/[#!?]/g, "")',
            test: "games: a check sign doesn't break the match",
        },
        {
            file: "insights",
            rule: "an opponent exit is not a hole",
            find: 'v.leftBy === "you" && v.lineKey',
            replace: "v.leftBy !== undefined && v.lineKey",
            test: "games: holes are the learner's own exits; opponent exits are listed apart",
        },
        {
            file: "insights",
            rule: "only games after through add spots",
            find: "(since !== null && !(v.endTime > since))",
            replace: "(since !== null && false)",
            test: "games: new spots: only games after `through`",
        },
        {
            file: "insights",
            rule: "a hole needs HOLE_MIN_GAMES games",
            find: "(seen.get(key) ?? 0) < HOLE_MIN_GAMES",
            replace: "(seen.get(key) ?? 0) < 1",
            test: "games: new spots: repeated holes only, oldest game first, our move as the mark",
        },
        {
            rule: "adding holes moves through on",
            find: "const newest = later(link.through, through) ?? null;",
            replace: "const newest = link.through;",
            test: "games: each hole is one miss, `through` moves on, and nothing happens unlinked",
        },
        {
            rule: "an unlink keeps through",
            find: "const keep = name === null || old?.last",
            replace: "const keep = name !== null && old?.last",
            test: "games: an unlink keeps `through`; relinking the same name after it keeps it, another resets",
        },
        {
            rule: "merge mixes through only within one account",
            find: "through: same ? (later(c.through, d.through) ?? null) : won.through",
            replace: "through: later(c.through, d.through) ?? null",
            test: "games: merge of two accounts keeps the later link's own `through`",
        },
        {
            rule: "merge keeps the later through",
            find: "same ? (later(c.through, d.through) ?? null) : won.through",
            replace: "won.through",
            test: "games: merge keeps the later link with the later `through`, either way round",
        },
        {
            file: "insights",
            rule: "five games are enough",
            find: "o.games.length >= RECORD_MIN_GAMES",
            replace: "o.games.length > RECORD_MIN_GAMES",
            test: "games: record: four games are too few, five are enough",
        },
        {
            file: "insights",
            rule: "four games are too few",
            find: "o.games.length >= RECORD_MIN_GAMES",
            replace: "o.games.length >= RECORD_MIN_GAMES - 1",
            test: "games: record: four games are too few, five are enough",
        },
        {
            file: "insights",
            rule: "a draw counts half",
            find: "(2 * a.wins + a.draws) * b.games - (2 * b.wins + b.draws) * a.games",
            replace: "a.wins * b.games - b.wins * a.games",
            test: "games: record: a draw counts half",
        },
        {
            file: "insights",
            rule: "equal scores go to more games",
            find: "b.games - a.games ||\n        cmp(a.family, b.family)",
            replace: "a.games - b.games ||\n        cmp(a.family, b.family)",
            test: "games: record: equal scores go to more games",
        },
        {
            file: "insights",
            rule: "then to the first name",
            find: "cmp(a.family, b.family) ||",
            replace: "cmp(b.family, a.family) ||",
            test: "games: record: equal scores and games go to the first name, then White",
        },
        {
            file: "insights",
            rule: "then to White",
            find: 'a.color === "white" ? -1 : 1',
            replace: 'a.color === "white" ? 1 : -1',
            test: "games: record: equal scores and games go to the first name, then White",
        },
        {
            file: "insights",
            rule: "each colour is its own opening",
            find: "`${g.color}\\n${g.family}`",
            replace: "g.family",
            test: "games: record: one family with each colour is two openings",
        },
        {
            file: "insights",
            rule: "best and worst need different scores",
            find: "score(best, worst) > 0",
            replace: "score(best, worst) >= 0",
            test: "games: record: no best or worst from one opening, or from equal scores",
        },
        {
            rule: "a missed puzzle returns after one day",
            find: "PUZZLE_DAYS = { 1: 1, 2: 3 }",
            replace: "PUZZLE_DAYS = { 1: 2, 2: 3 }",
            test: "puzzles: a miss returns a day later",
        },
        {
            rule: "then after three days",
            find: "PUZZLE_DAYS = { 1: 1, 2: 3 }",
            replace: "PUZZLE_DAYS = { 1: 1, 2: 2 }",
            test: "puzzles: solved when due, it returns once more three days later",
        },
        {
            rule: "a puzzle miss starts over",
            find: "const step = !result.clean ? 1 :",
            replace: "const step = !result.clean ? old?.step || 1 :",
            test: "puzzles: a miss on the second return starts it over",
        },
        {
            rule: "an early clean solve doesn't advance a puzzle",
            find: "if (result.clean && old && old.step !== 0 && !isPuzzleDue(old, now)) return state;",
            replace: "",
            test: "puzzles: a clean solve before it's due changes nothing",
        },
        {
            rule: "a puzzle is due exactly on its date",
            find: "new Date(m.due) <= now",
            replace: "new Date(m.due) < now",
            test: "puzzles: a puzzle is due exactly on its date, not before",
        },
        {
            rule: "solved never goes back",
            find: "solved: result.clean || old?.solved === true",
            replace: "solved: result.clean",
            test: "puzzles: a solved puzzle stays solved when missed later",
        },
        {
            rule: "the later puzzle mark wins a merge",
            find: "const won = !theirs || mine.at >= theirs.at",
            replace: "const won = !theirs || mine.at <= theirs.at",
            test: "puzzles: merge: the later try wins, either way round",
        },
        {
            rule: "a tie keeps the local puzzle mark",
            find: "const won = !theirs || mine.at >= theirs.at",
            replace: "const won = !theirs || mine.at > theirs.at",
            test: "puzzles: merge: equal times keep this device's mark",
        },
        {
            rule: "a merge never takes a solve back",
            find: "solved: mine.solved || theirs?.solved === true",
            replace: "solved: won.solved",
            test: "puzzles: merge: solved on either side stays solved, whichever try is later",
        },
        {
            rule: "the least tried opening goes first in a mix",
            find: ".sort((a, b) => a.tried - b.tried)",
            replace: "",
            test: "puzzles: a mix starts with the openings tried least, so it reaches them all",
        },
        {
            rule: "waiting puzzles aren't picked",
            find: "ids.filter((id) => !state.puzzles?.[id])",
            replace:
                "ids.filter((id) => { const m = state.puzzles?.[id]; return !m || (m.step !== 0 && !isPuzzleDue(m, now)); })",
            test: "puzzles: one opening: due, then never tried; solved and waiting ones are left out",
        },
        {
            rule: "the most overdue puzzle comes first",
            find: "order(x.due!, y.due!)",
            replace: "order(y.due!, x.due!)",
            test: "puzzles: most overdue first, then by id",
        },
        {
            rule: "a mix takes one from each opening in turn",
            find: "const id = untried[i];\n            if (id !== undefined) picked",
            replace: "if (i === 0) for (const id of untried) picked",
            test: "puzzles: a mix takes the due ones, then one from each opening in turn, up to its size",
        },
        {
            rule: "puzzle dates are normalised",
            find: "shape.test(v) ? new Date(v).toISOString() : null",
            replace: "shape.test(v) ? v : null",
            test: "puzzles: rows with Postgres dates read back as the same marks, so nothing is pushed again",
        },
        {
            rule: "due is set exactly when a step is",
            find: "return m.due === null || m.due === undefined ? { slug, at, solved, step, due: null } : null;",
            replace: "return { slug, at, solved, step, due: null };",
            test: "puzzles: malformed marks are dropped from storage and from rows",
        },
    ];
    mkdirSync(dir, { recursive: true });
    try {
        for (const [i, m] of mutants.entries()) {
            const kind = m.file ?? "progress";
            const source = sources[kind];
            const broken = source.replace(m.find, m.replace);
            if (broken === source) {
                say(false, `mutation "${m.rule}" did not apply`);
                continue;
            }
            const file = join(dir, `${kind}-${i}.ts`);
            writeFileSync(file, broken);
            const mod = (await import(file)) as Progress & Insights;
            const [p, g] = kind === "progress" ? [mod, insights] : [progress, mod];
            const hit = [...troubleSuite(p), ...puzzleSuite(p), ...gamesSuite(p, g)].find(
                ([, msg]) => msg === m.test,
            );
            say(hit !== undefined && !hit[0], `breaking "${m.rule}" is caught`);
            // The vectors must pin the rule too, or the Swift twin could break it unnoticed.
            say(
                renderVectors(buildVectors(p, g)) !== vectors,
                `breaking "${m.rule}" changes the parity vectors`,
            );
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// --- Replay (lib/game-replay.ts): recorded SAN games into positions. ---------------------------
// game-replay.ts is chess.js itself, so breaking it proves nothing about the vectors. What must
// be proven is that the "replay" vectors catch a WRONG READER, like a Swift twin that forgets the
// castling rook. So this file carries its own small SAN reader, written without chess.js: it must
// reproduce every replay vector, and each deliberately broken copy of it must fail the named
// test for its feature and no longer reproduce the vectors.
// It also writes each position's `epd` the chess.js way: castling rights, and an en-passant square
// only when a pawn can legally take there.
type Bug =
    | "castling rook"
    | "en passant pawn"
    | "en passant square always written"
    | "castling rights kept after a rook is taken"
    | "promotion piece"
    | "pins"
    | "strict SAN";
type ReplayOut = { uci: string; placement: string; epd: string }[] | null;

function readGame(sans: string[], bug?: Bug): ReplayOut {
    const board: (string | null)[] = Array<string | null>(64).fill(null); // a1 = 0, h8 = 63
    for (let f = 0; f < 8; f++) {
        board[f] = "RNBQKBNR"[f]!;
        board[8 + f] = "P";
        board[48 + f] = "p";
        board[56 + f] = "rnbqkbnr"[f]!;
    }
    const rights = new Set(["K", "Q", "k", "q"]);
    let white = true;
    let ep = -1;
    const name = (i: number) => "abcdefgh"[i % 8]! + String(Math.floor(i / 8) + 1);
    const at = (b: (string | null)[], f: number, r: number) =>
        f >= 0 && f < 8 && r >= 0 && r < 8 ? b[r * 8 + f] : undefined;
    const mine = (p: string | null | undefined, w: boolean) =>
        typeof p === "string" && (p === p.toUpperCase()) === w;
    const KNIGHT = [
        [1, 2],
        [2, 1],
        [2, -1],
        [1, -2],
        [-1, -2],
        [-2, -1],
        [-2, 1],
        [-1, 2],
    ];
    const KING = [
        [1, 0],
        [1, 1],
        [0, 1],
        [-1, 1],
        [-1, 0],
        [-1, -1],
        [0, -1],
        [1, -1],
    ];
    const ROOK = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
    ];
    const BISHOP = [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
    ];
    // Whether side `w` attacks square t.
    const attacked = (b: (string | null)[], t: number, w: boolean) => {
        const tf = t % 8;
        const tr = Math.floor(t / 8);
        const is = (p: string | null | undefined, type: string) =>
            mine(p, w) && p!.toUpperCase() === type;
        for (const df of [-1, 1]) if (is(at(b, tf + df, tr + (w ? -1 : 1)), "P")) return true;
        for (const [df, dr] of KNIGHT) if (is(at(b, tf + df!, tr + dr!), "N")) return true;
        for (const [df, dr] of KING) if (is(at(b, tf + df!, tr + dr!), "K")) return true;
        for (const [df, dr] of [...ROOK, ...BISHOP]) {
            for (let f = tf + df!, r = tr + dr!; at(b, f, r) !== undefined; f += df!, r += dr!) {
                const p = at(b, f, r);
                if (!p) continue;
                const type = p.toUpperCase();
                const straight = df === 0 || dr === 0;
                if (mine(p, w) && (type === "Q" || type === (straight ? "R" : "B"))) return true;
                break;
            }
        }
        return false;
    };
    const inCheck = (b: (string | null)[], w: boolean) => attacked(b, b.indexOf(w ? "K" : "k"), !w);
    // Whether a knight, bishop, rook, queen or king on `from` moves like itself to `to`.
    const reaches = (b: (string | null)[], type: string, from: number, to: number) => {
        const df = (to % 8) - (from % 8);
        const dr = Math.floor(to / 8) - Math.floor(from / 8);
        if (type === "N") return KNIGHT.some(([x, y]) => x === df && y === dr);
        if (type === "K") return Math.max(Math.abs(df), Math.abs(dr)) === 1;
        const straight = df === 0 || dr === 0;
        const diagonal = Math.abs(df) === Math.abs(dr);
        if (!(type === "Q" ? straight || diagonal : type === "R" ? straight : diagonal))
            return false;
        if (df === 0 && dr === 0) return false;
        const sf = Math.sign(df);
        const sr = Math.sign(dr);
        for (let i = from + sr * 8 + sf; i !== to; i += sr * 8 + sf) if (b[i]) return false;
        return true;
    };
    const out: { uci: string; placement: string; epd: string }[] = [];
    for (const raw of sans) {
        const san = raw.replace(/[+#!?]/g, "");
        const home = white ? 0 : 56;
        let uci: string;
        if (san === "O-O" || san === "O-O-O") {
            const long = san === "O-O-O";
            const right = long ? (white ? "Q" : "q") : white ? "K" : "k";
            const [rook, kingTo, rookTo] = long ? [0, 2, 3] : [7, 6, 5];
            const between = long ? [1, 2, 3] : [5, 6];
            if (!rights.has(right) || between.some((f) => board[home + f])) return null;
            if ([4, kingTo, rookTo].some((f) => attacked(board, home + f, !white))) return null;
            board[home + kingTo] = board[home + 4]!;
            board[home + 4] = null;
            if (bug !== "castling rook") {
                board[home + rookTo] = board[home + rook]!;
                board[home + rook] = null;
            }
            uci = name(home + 4) + name(home + kingTo);
            ep = -1;
            for (const r of white ? ["K", "Q"] : ["k", "q"]) rights.delete(r);
        } else {
            const m = /^([NBRQK])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([NBRQ]))?$/.exec(san);
            if (!m) return null;
            const type = m[1] ?? "P";
            const to = m[5]!.charCodeAt(0) - 97 + (Number(m[5]![1]) - 1) * 8;
            const capture = m[4] === "x";
            const dir = white ? 8 : -8;
            const target = board[to];
            if (mine(target, white)) return null;
            // Every piece of this type that can make the move, then the one the SAN names. SAN
            // is read strictly: its disambiguation must be exactly the one needed.
            const legal: number[] = [];
            for (let from = 0; from < 64; from++) {
                const p = board[from];
                if (!mine(p, white) || p!.toUpperCase() !== type) continue;
                let ok: boolean;
                if (type === "P") {
                    const fileStep = Math.abs((to % 8) - (from % 8));
                    if (capture)
                        ok =
                            fileStep === 1 &&
                            to - from - dir === (to % 8) - (from % 8) &&
                            (target != null || to === ep);
                    else {
                        const twoFrom = white ? 8 : 48;
                        ok =
                            fileStep === 0 &&
                            !target &&
                            (to - from === dir ||
                                (to - from === 2 * dir &&
                                    Math.floor(from / 8) === twoFrom / 8 &&
                                    !board[from + dir]));
                    }
                } else ok = capture === (target != null) && reaches(board, type, from, to);
                if (!ok) continue;
                if (bug !== "pins" || type === "K") {
                    const next = [...board];
                    next[to] = next[from]!;
                    next[from] = null;
                    if (type === "P" && to === ep) next[to - dir] = null;
                    if (inCheck(next, white)) continue;
                }
                legal.push(from);
            }
            const found = legal.filter(
                (f) => (!m[2] || name(f)[0] === m[2]) && (!m[3] || name(f)[1] === m[3]),
            );
            if (found.length !== 1) return null;
            const from = found[0]!;
            if (bug === "strict SAN") {
                // a loose reader: any disambiguation that names the piece is accepted
            } else if (type === "P") {
                if (m[3] || (capture ? !m[2] : m[2])) return null;
            } else {
                const others = legal.filter((f) => f !== from);
                const sameFile = others.some((f) => f % 8 === from % 8);
                const sameRank = others.some((f) => Math.floor(f / 8) === Math.floor(from / 8));
                const needFile = others.length > 0 && (!sameFile || sameRank);
                const needRank = others.length > 0 && sameFile;
                if (Boolean(m[2]) !== needFile || Boolean(m[3]) !== needRank) return null;
            }
            const last = Math.floor(to / 8) === (white ? 7 : 0);
            if ((type === "P" && last) !== (m[6] !== undefined)) return null;
            let piece = board[from]!;
            if (m[6]) {
                const promo = bug === "promotion piece" ? "Q" : m[6];
                piece = white ? promo : promo.toLowerCase();
            }
            if (type === "P" && to === ep && bug !== "en passant pawn") board[to - dir] = null;
            board[to] = piece;
            board[from] = null;
            ep = type === "P" && Math.abs(to - from) === 16 ? from + dir : -1;
            if (type === "K") for (const r of white ? ["K", "Q"] : ["k", "q"]) rights.delete(r);
            uci = name(from) + name(to) + (m[6]?.toLowerCase() ?? "");
        }
        for (const [corner, right] of [
            [0, "Q"],
            [7, "K"],
            [56, "q"],
            [63, "k"],
        ] as const)
            if (!mine(board[corner], corner < 8) || board[corner]!.toUpperCase() !== "R")
                if (bug !== "castling rights kept after a rook is taken" || !board[corner])
                    rights.delete(right);
        white = !white;
        // The en-passant square, written only when a pawn of the side to move can take there
        // without leaving its own king in check.
        let epField = "-";
        if (ep >= 0) {
            const pushed = ep + (white ? -8 : 8);
            const pawn = white ? "P" : "p";
            const can = [-1, 1].some((df) => {
                const f = (pushed % 8) + df;
                if (f < 0 || f > 7) return false;
                const from = pushed + df;
                if (board[from] !== pawn) return false;
                const next = [...board];
                next[ep] = pawn;
                next[from] = null;
                next[pushed] = null;
                return !inCheck(next, white);
            });
            if (can || bug === "en passant square always written") epField = name(ep);
        }
        const castle = ["K", "Q", "k", "q"].filter((r) => rights.has(r)).join("") || "-";
        const ranks: string[] = [];
        for (let r = 7; r >= 0; r--) {
            let row = "";
            for (let f = 0; f < 8; f++) row += board[r * 8 + f] ?? "1";
            ranks.push(row.replace(/1+/g, (ones) => String(ones.length)));
        }
        const placement = ranks.join("/");
        out.push({ uci, placement, epd: `${placement} ${white ? "w" : "b"} ${castle} ${epField}` });
    }
    return out;
}

{
    // game-replay.ts itself.
    const plies = replay(["e4", "e5", "Nf3"]);
    say(
        plies?.map((x) => x.uci).join() === "e2e4,e7e5,g1f3" &&
            plies[2]?.san === "Nf3" &&
            placement(plies[2]!.fen) === "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R" &&
            replay(["e4", "e5", "Zz9", "Nc6"]) === null &&
            replay([])?.length === 0,
        "replay: game-replay.ts plays SANs into positions and gives null on a bad one",
    );
    type ReplayCase = { name: string; kind: string; sans: string[]; expect: ReplayOut };
    const cases = (JSON.parse(vectors) as { cases: ReplayCase[] }).cases.filter(
        (c) => c.kind === "replay",
    );
    const groups = [...new Set(REPLAY_GAMES.map((r) => r.group)), "random game"];
    const suite = (bug?: Bug): Result[] =>
        groups.map((group) => {
            const mine = cases.filter((c) => c.name.startsWith(`replay: ${group}`));
            const ok =
                mine.length > 0 &&
                mine.every(
                    (c) => JSON.stringify(readGame(c.sans, bug)) === JSON.stringify(c.expect),
                );
            return [ok, `replay: an independent reader reproduces the ${group} vectors`];
        });
    for (const [ok, msg] of suite()) say(ok, msg);
    say(
        cases.length === REPLAY_GAMES.length + 40 && cases.some((c) => c.expect === null),
        `replay: ${cases.length} vectors, unreadable games included`,
    );
    const bugs: { bug: Bug; group: string }[] = [
        { bug: "castling rook", group: "castling" },
        { bug: "en passant pawn", group: "en passant" },
        { bug: "en passant square always written", group: "en passant" },
        { bug: "castling rights kept after a rook is taken", group: "random game" },
        { bug: "promotion piece", group: "promotion" },
        { bug: "pins", group: "pin" },
        { bug: "strict SAN", group: "unreadable" },
    ];
    for (const { bug, group } of bugs) {
        const results = suite(bug);
        const hit = results.find(([, msg]) => msg.endsWith(`the ${group} vectors`));
        say(hit !== undefined && !hit[0], `breaking the reader's ${bug} is caught (${group})`);
        say(
            cases.some((c) => JSON.stringify(readGame(c.sans, bug)) !== JSON.stringify(c.expect)),
            `breaking the reader's ${bug} no longer matches the parity vectors`,
        );
    }
}

// --- Cloud evaluations (lib/cloud-eval.ts, move-verdict.ts, opening-names.ts, and
// game-replay.ts's `line`). The suite reads each vector's INPUT the way the Swift twin does and
// runs the module on it, so it also runs against mutated copies of the modules below. It also
// checks game-replay.ts's thumbPly (the position a game's row shows).
type AnyCase = { name: string; kind: string; [k: string]: unknown };
const vectorCases = (JSON.parse(vectors) as { cases: AnyCase[] }).cases;
const ofKind = (kind: string) => vectorCases.filter((c) => c.kind === kind);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const near = (a: unknown, b: unknown) =>
    a === null || b === null ? a === b : Math.abs(Number(a) - Number(b)) < 1e-9;

// A drop of EXACTLY `edge` in doubles (best line +b, played line +x, White to move), found by
// walking x one ulp at a time. Too exact for a parity vector (another platform's exp may land one
// ulp away), so it is checked here only.
type VerdictInput = Parameters<Analysis["verdict"]>[0];
function exactEdge(edge: number): VerdictInput {
    const chance = (cp: number) => analysis.winChance({ ucis: [], cp }, "white");
    const buf = new DataView(new ArrayBuffer(8));
    const step = (x: number, dir: 1 | -1) => {
        buf.setFloat64(0, x);
        buf.setBigInt64(0, buf.getBigInt64(0) + BigInt(x >= 0 ? dir : -dir));
        return buf.getFloat64(0);
    };
    for (let b = -800; b <= 800; b += 3) {
        const best = chance(b);
        // Bisection for the real x with chance(x) = best - edge, then a walk around it.
        let lo = -9000;
        let hi = b;
        for (let i = 0; i < 200; i++) {
            const mid = (lo + hi) / 2;
            if (best - chance(mid) > edge) lo = mid;
            else hi = mid;
        }
        for (const dir of [1, -1] as const) {
            let x = hi;
            for (let i = 0; i < 4000; i++, x = step(x, dir)) {
                if (best - chance(x) === edge) {
                    const ev = {
                        depth: 30,
                        lines: [
                            { ucis: ["g1f3"], cp: b },
                            { ucis: ["a2a3"], cp: x },
                        ],
                    };
                    return {
                        before: ev,
                        after: null,
                        playedUci: "a2a3",
                        mover: "white",
                        book: false,
                    };
                }
            }
        }
    }
    throw new Error(`no exact drop of ${edge} found`);
}
const EDGES = [
    [0.05, "inaccuracy"],
    [0.1, "mistake"],
    [0.15, "blunder"],
] as const;
const edgeInputs = EDGES.map(([edge, word]) => [exactEdge(edge), word] as const);

function analysisSuite(a: Analysis): Result[] {
    const results: Result[] = [];
    const check = (ok: boolean, msg: string) => results.push([ok, msg]);
    const lines = ofKind("line");
    check(
        lines.length > 0 &&
            lines.every((c) => {
                const fen = fenAfter(c.sans as string[]);
                const ucis = a.normaliseLine(fen, c.ucis as string[]);
                const sans = ucis && a.line(fen, ucis);
                return same(ucis && sans ? { ucis, sans } : null, c.expect);
            }),
        "line: normaliseLine then line reproduce every line vector",
    );
    const verdicts = ofKind("moveVerdict");
    check(
        verdicts.length > 0 &&
            verdicts.every((c) => {
                const input = c.input as VerdictInput;
                const expect = c.expect as { verdict: unknown; lost: unknown; chance?: number };
                const best = input.before?.lines[0];
                return (
                    a.verdict(input) === expect.verdict &&
                    near(a.chanceLost(input), expect.lost) &&
                    (best
                        ? near(a.winChance(best, input.mover), expect.chance)
                        : !("chance" in expect))
                );
            }),
        "moveVerdict: verdict, chanceLost and winChance reproduce every moveVerdict vector",
    );
    check(
        edgeInputs.every(([input, word]) => a.verdict(input) === word),
        "moveVerdict: a drop of exactly 0.05, 0.10 or 0.15 falls in the worse band",
    );
    const texts = ofKind("evalText");
    check(
        texts.length > 0 && texts.every((c) => a.evalText(c.line as never) === c.expect),
        "evalText: reproduces every evalText vector",
    );
    const names = namesMap();
    const openings = ofKind("opening");
    check(
        openings.length > 0 &&
            openings.every((c) => {
                const plies = replay(c.sans as string[]);
                return (
                    plies !== null &&
                    same(a.openingOf(names, plies, c.upTo as number | undefined), c.expect)
                );
            }),
        "opening: openingOf over the replayed game reproduces every opening vector",
    );
    // nameKey is the chess.js EPD, the same key the replay vectors' `epd` carries.
    const replays = ofKind("replay");
    check(
        replays.every((c) => {
            const plies = replay(c.sans as string[]);
            const expect = c.expect as { epd: string }[] | null;
            return expect === null
                ? plies === null
                : plies?.every((x, i) => a.nameKey(x.fen) === expect[i]!.epd);
        }),
        "opening: nameKey is each replay vector's epd",
    );
    // Which position a game's row shows, worked out by hand.
    check(
        a.thumbPly(40, 6, 9) === 7 && a.thumbPly(40, 8, 5) === 9 && a.thumbPly(40, 0, 2) === 1,
        "thumb: the position just after the move that left our line, before any name",
    );
    check(
        a.thumbPly(40, null, 5) === 5 && a.thumbPly(40, null, null) === 40,
        "thumb: else the named position, else the final one",
    );
    check(
        a.thumbPly(5, 7, null) === 5 &&
            a.thumbPly(3, null, 6) === 3 &&
            a.thumbPly(0, 0, null) === 0 &&
            a.thumbPly(0, null, null) === 0,
        "thumb: never past the end of the game",
    );
    return results;
}
for (const [ok, msg] of analysisSuite(analysis)) say(ok, msg);
{
    const kinds = ["line", "moveVerdict", "evalText", "opening"].map(
        (k) => `${k} ${ofKind(k).length}`,
    );
    say(
        ofKind("line").some((c) => c.expect === null) &&
            ofKind("opening").some((c) => c.expect === null) &&
            ofKind("moveVerdict").some((c) => (c.expect as { verdict: unknown }).verdict === null),
        `cloud evaluations: ${kinds.join(", ")} vectors, unknown and unplayable cases included`,
    );
    // The cloud-eval cache key, the replay key and the catalog's key are one convention.
    say(
        ofKind("line")
            .filter((c) => (c.ucis as string[]).some((u) => /^e[18][ah][18]$/.test(u)))
            .some((c) => c.expect !== null),
        "line: Lichess's king-takes-rook castling is among the vectors",
    );
}

// Mutants of the cloud-evaluation modules and thumbPly: each must fail its named test, and (except where
// noted) change the parity vectors, or a Swift twin could break the rule unnoticed.
{
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const read = (f: string) => readFileSync(join(root, "apps/web/lib", f), "utf8");
    const sources = {
        "cloud-eval": read("cloud-eval.ts"),
        "move-verdict": read("move-verdict.ts"),
        "opening-names": read("opening-names.ts"),
        "game-replay": read("game-replay.ts"),
    };
    const dir = join(root, `apps/web/node_modules/.check-progress-eval-${process.pid}`);
    type EvalMutant = {
        file: keyof typeof sources;
        rule: string;
        find: string;
        replace: string;
        test: string;
        vectorsBlind?: true; // only an exact double can show it: not pinned by the vectors
    };
    const mutants: EvalMutant[] = [
        {
            file: "cloud-eval",
            rule: "Lichess castling is normalised",
            find: "const uci = castling(game.fen(), raw);",
            replace: "const uci = raw;",
            test: "line: normaliseLine then line reproduce every line vector",
        },
        {
            file: "move-verdict",
            rule: "the blunder band starts at 0.15 inclusive",
            find: "if (lost >= 0.15)",
            replace: "if (lost > 0.15)",
            test: "moveVerdict: a drop of exactly 0.05, 0.10 or 0.15 falls in the worse band",
            vectorsBlind: true,
        },
        {
            file: "move-verdict",
            rule: "the inaccuracy band starts at 0.05 inclusive",
            find: "if (lost >= 0.05)",
            replace: "if (lost > 0.05)",
            test: "moveVerdict: a drop of exactly 0.05, 0.10 or 0.15 falls in the worse band",
            vectorsBlind: true,
        },
        {
            file: "move-verdict",
            rule: "a band edge in the right place",
            find: "if (lost >= 0.1)",
            replace: "if (lost >= 0.11)",
            test: "moveVerdict: verdict, chanceLost and winChance reproduce every moveVerdict vector",
        },
        {
            file: "move-verdict",
            rule: "the best move is called best",
            find: 'if (best.ucis[0] === input.playedUci) return "best";',
            replace: "",
            test: "moveVerdict: verdict, chanceLost and winChance reproduce every moveVerdict vector",
        },
        {
            file: "move-verdict",
            rule: "book wins over the evaluations",
            find: 'if (input.book) return "book";',
            replace: "",
            test: "moveVerdict: verdict, chanceLost and winChance reproduce every moveVerdict vector",
        },
        {
            file: "move-verdict",
            rule: "the played move's own line comes first",
            find: "if (own) return winChance(own, input.mover);",
            replace: "",
            test: "moveVerdict: verdict, chanceLost and winChance reproduce every moveVerdict vector",
        },
        {
            file: "move-verdict",
            rule: "winChance reads centipawns from the side's view",
            find: '(side === "white" ? cp : -cp)',
            replace: '(side === "white" ? -cp : cp)',
            test: "moveVerdict: verdict, chanceLost and winChance reproduce every moveVerdict vector",
        },
        {
            file: "move-verdict",
            rule: "winChance gives a mate to its side",
            find: 'whiteMates === (side === "white")',
            replace: 'whiteMates !== (side === "white")',
            test: "moveVerdict: verdict, chanceLost and winChance reproduce every moveVerdict vector",
        },
        {
            file: "move-verdict",
            rule: "evalText rounds half away from zero",
            find: "Math.floor(Math.abs(cp) / 10 + 0.5)",
            replace: "Math.round(Math.abs(cp) / 10 - 0.01)",
            test: "evalText: reproduces every evalText vector",
        },
        {
            file: "opening-names",
            rule: "the deepest name wins",
            find: "for (let ply = Math.min(plies.length, upTo ?? plies.length); ply >= 1; ply--) {",
            replace:
                "for (let ply = 1; ply <= Math.min(plies.length, upTo ?? plies.length); ply++) {",
            test: "opening: openingOf over the replayed game reproduces every opening vector",
        },
        {
            file: "opening-names",
            rule: "upTo limits the search",
            find: "Math.min(plies.length, upTo ?? plies.length)",
            replace: "plies.length",
            test: "opening: openingOf over the replayed game reproduces every opening vector",
        },
        {
            file: "opening-names",
            rule: "the key keeps chess.js's en-passant square",
            find: "return epdOf(fen);",
            replace: 'return epdOf(fen).replace(/ [a-h][36]$/, " -");',
            test: "opening: openingOf over the replayed game reproduces every opening vector",
        },
        {
            file: "game-replay",
            rule: "the row shows the position after the exit",
            find: "leftPly + 1",
            replace: "leftPly",
            test: "thumb: the position just after the move that left our line, before any name",
        },
        {
            file: "game-replay",
            rule: "the exit wins over the name",
            find: "leftPly !== null ? leftPly + 1 : (namedPly ?? total)",
            replace: "namedPly ?? (leftPly !== null ? leftPly + 1 : total)",
            test: "thumb: the position just after the move that left our line, before any name",
        },
        {
            file: "game-replay",
            rule: "never past the end",
            find: "Math.min(ply, total)",
            replace: "ply",
            test: "thumb: never past the end of the game",
        },
    ];
    mkdirSync(dir, { recursive: true });
    try {
        for (const [i, m] of mutants.entries()) {
            const source = sources[m.file];
            const broken = source.replace(m.find, m.replace);
            if (broken === source) {
                say(false, `mutation "${m.rule}" did not apply`);
                continue;
            }
            const file = join(dir, `${m.file}-${i}.ts`);
            writeFileSync(file, broken);
            const a = { ...analysis, ...((await import(file)) as Partial<Analysis>) } as Analysis;
            const hit = analysisSuite(a).find(([, msg]) => msg === m.test);
            say(hit !== undefined && !hit[0], `breaking "${m.rule}" is caught`);
            if (!m.vectorsBlind)
                say(
                    renderVectors(buildVectors(progress, insights, a)) !== vectors,
                    `breaking "${m.rule}" changes the parity vectors`,
                );
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// --- The game viewer's claims (components/games/judgements.ts) and its Newer and Older
// (neighbours.ts): what the page may say about a game Lichess knows only the opening of, and when
// there is no game that way. Also run against the mutants below.
type Judging = typeof judging;
type Sides = typeof sides;
type Answer = "eval" | "none" | "failed" | "paused" | undefined; // undefined: not asked yet

function claimsSuite(j: Judging): [boolean, string][] {
    const SWEPT = 31;
    const line = { ucis: ["a2a3"], cp: 20 };
    const evalsOf = (answers: Answer[], sweeping: boolean): judging.Evals => ({
        get: (fen) => {
            const a = answers[Number(fen)];
            return a === "eval" ? { depth: 30, lines: [line] } : a === "none" ? null : undefined;
        },
        status: (fen) => {
            const a = answers[Number(fen)];
            if (a === "eval") return "ready";
            return a ?? "loading";
        },
        sweeping,
    });
    const known = (n: number): Answer[] => Array.from({ length: n }, () => "eval");
    const cover = (total: number, answers: Answer[], sweeping = false, over = false) =>
        j.coverage({
            fens: Array.from({ length: total + 1 }, (_, i) => String(i)),
            evals: evalsOf(answers, sweeping),
            swept: SWEPT,
            over,
        });

    // The learner is White; every move played is one Lichess doesn't list.
    const clean = (verdicts: (judging.Judgement["verdict"] | null)[], answers: Answer[]) =>
        j.cleanNote({
            judgements: verdicts.map((verdict) => (verdict ? { verdict } : null)),
            side: "white",
            plies: verdicts.map(() => ({ san: "h4", uci: "h2h4", fen: "" })),
            fens: Array.from({ length: verdicts.length + 1 }, (_, i) => String(i)),
            evals: evalsOf(answers, false),
        });

    const three: Answer[] = ["none", "none", "none"];
    const after9 = cover(60, [...known(19), ...three]);
    // 20 plies, with only positions 0, 1, 2 and (after End) 19 and 20 answered.
    const atEnd: Answer[] = known(3);
    atEnd[19] = "eval";
    atEnd[20] = "eval";
    const jumped = cover(20, atEnd, true);
    const lost = cover(60, [...known(19), "none", "failed", "none", "none"]);
    const held = cover(60, [...known(19), "none", "none", "paused"], true);
    const later: Answer[] = [...known(10), ...three];
    later[40] = "eval";
    later[41] = "failed";
    const stepped = cover(60, later);
    return [
        [
            after9.settled && after9.note === "Lichess has no evaluations after move 9.",
            "claims: three positions without an evaluation end the evaluations",
        ],
        [
            !cover(60, [...known(19), "none", "none"], true).settled,
            "claims: two in a row are not enough",
        ],
        [
            !jumped.settled && jumped.note === "Looking up evaluations…",
            "claims: End in a short game settles nothing while the look-ups run",
        ],
        [
            !lost.settled && lost.note === "Couldn't look up every move. Step to one to try again.",
            "claims: a failed look-up is not a position without an evaluation",
        ],
        [
            !held.settled && held.note === "Evaluations paused for a minute.",
            "claims: nor is a paused one",
        ],
        [stepped.note === null, "claims: nor is one that failed after the look-ups were done"],
        [
            cover(20, known(21)).note === null && cover(20, known(21)).settled,
            "claims: a game known to its end needs no note",
        ],
        [
            cover(20, [...known(20), "none"], false, true).note === null,
            "claims: checkmate on the board isn't a missing evaluation",
        ],
        [
            cover(60, known(31)).note === "Looked up to move 15 first, the rest as you go.",
            "claims: a long known opening says how far it was looked up",
        ],
        [
            !cover(60, three).settled &&
                cover(60, three).note === "Lichess has no evaluations for this game.",
            "claims: nothing known settles nothing",
        ],
        [
            clean(["book", "book", "good", "good", null, "good", "good"], [...known(5), "none"]) ===
                "No mistakes found up to move 2. Move 3 isn't among Lichess's top moves, and it has no evaluation.",
            "claims: the first unjudged move ends the claim",
        ],
        [
            clean(["book", "good", null], [...known(3), "failed"]) ===
                "No mistakes found up to move 1.",
            "claims: a move whose look-up failed isn't said to have no evaluation",
        ],
        [
            clean(["book", "good", "inaccuracy"], known(4)) === null &&
                clean(["book", "blunder", "good"], known(4)) === "No mistakes found up to move 2.",
            "claims: the learner's own slips withdraw it, the opponent's don't",
        ],
        [clean([null, "good", "good"], known(4)) === null, "claims: none without a judged move"],
    ];
}

function sidesSuite(n: Sides): [boolean, string][] {
    const game = (id: string, result: "win" | "loss", color: "white" | "black") => ({
        id,
        result,
        color,
        timeClass: "blitz" as const,
    });
    const games = [
        game("e", "win", "white"),
        game("d", "loss", "white"),
        game("c", "win", "black"),
        game("b", "loss", "white"),
        game("a", "loss", "black"),
    ];
    const all = { games, checked: 5, complete: true };
    const part = { games: games.slice(0, 3), checked: 3, complete: false };
    const at = (...a: Parameters<Sides["neighbours"]>) => {
        const s = n.neighbours(...a);
        const show = (x: sides.Side) => x.id ?? (x.end ? "end" : "?");
        return `${show(s.newer)} ${show(s.older)}`;
    };
    const wins = { ids: ["e", "c"], complete: true };
    const losses = { ids: ["d"], complete: false };
    const named = { ids: ["d"], complete: false };
    return [
        [
            at("c", wins, "result=wins", null) === "e end",
            "neighbours: a complete list has its own ends",
        ],
        [
            at("d", losses, "result=losses", part) === "end ?",
            "neighbours: a list that could still grow doesn't claim its end",
        ],
        [
            at("d", losses, "result=losses", all) === "end b" &&
                at("b", losses, "result=losses", all) === "d a" &&
                at("d", losses, "result=losses&color=white", all) === "end b" &&
                at("b", losses, "result=losses&color=white", all) === "d end",
            "neighbours: it grows through the list's own filters",
        ],
        [
            at("d", named, "opening=Sicilian+Defense", all) === "end c",
            "neighbours: past an opening filter's games comes the whole history",
        ],
        [
            at("c", null, "", part) === "d ?" && at("a", null, "", all) === "b end",
            "neighbours: without a list, the history, which ends only once it's all read",
        ],
        [
            at("e", null, "", { ...part, checked: 0 }) === "? d" &&
                at("e", null, "", part) === "end d",
            "neighbours: the newest game is the newest only once its month has been read",
        ],
    ];
}

for (const [ok, msg] of [...claimsSuite(judging), ...sidesSuite(sides)]) say(ok, msg);

{
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const read = (f: string) => readFileSync(join(root, "apps/web/components/games", f), "utf8");
    const sources = { judgements: read("judgements.ts"), neighbours: read("neighbours.ts") };
    // Two folders under apps/web, like components/games, so the relative imports still resolve.
    const dir = join(root, `apps/web/node_modules/.check-progress-viewer-${process.pid}`);
    type ViewerMutant = {
        file: keyof typeof sources;
        rule: string;
        find: string;
        replace: string;
        test: string;
    };
    const mutants: ViewerMutant[] = [
        {
            file: "judgements",
            rule: "nothing is settled until the look-ups are done",
            find: "if (open !== null) {",
            replace: "if (open !== null && last < total) {",
            test: "claims: End in a short game settles nothing while the look-ups run",
        },
        {
            file: "judgements",
            rule: "a failed look-up isn't an answer",
            find: "if (a === undefined) return p;",
            replace: "",
            test: "claims: a failed look-up is not a position without an evaluation",
        },
        {
            file: "judgements",
            rule: "a paused look-up isn't an answer",
            find: "if (a === undefined) return p;",
            replace: "",
            test: "claims: nor is a paused one",
        },
        {
            file: "judgements",
            rule: "only Lichess's own answer ends the evaluations",
            find: "next.every((e) => e === null)",
            replace: "next.every((e) => !e)",
            test: "claims: nor is one that failed after the look-ups were done",
        },
        {
            file: "judgements",
            rule: "an unjudged move ends the claim",
            find: "const gap = mine.findIndex((i) => !judgements[i]);",
            replace: "const gap = -1;",
            test: "claims: the first unjudged move ends the claim",
        },
        {
            file: "judgements",
            rule: "a move has no evaluation only when Lichess says so",
            find: "|| evals.get(fens[open + 1]!) !== null",
            replace: "",
            test: "claims: a move whose look-up failed isn't said to have no evaluation",
        },
        {
            file: "judgements",
            rule: "only the learner's slips count",
            find: "slipOf(j) && playedBy(i, side)",
            replace: "slipOf(j)",
            test: "claims: the learner's own slips withdraw it, the opponent's don't",
        },
        {
            file: "neighbours",
            rule: "an end is claimed only when everything is known",
            find: "end: older === null && whole",
            replace: "end: older === null",
            test: "neighbours: a list that could still grow doesn't claim its end",
        },
        {
            file: "neighbours",
            rule: "a growing list keeps its filters",
            find: "games.filter(passes)",
            replace: "games",
            test: "neighbours: it grows through the list's own filters",
        },
    ];
    mkdirSync(dir, { recursive: true });
    try {
        for (const [i, m] of mutants.entries()) {
            const source = sources[m.file];
            const broken = source.replace(m.find, m.replace);
            if (broken === source) {
                say(false, `mutation "${m.rule}" did not apply`);
                continue;
            }
            const file = join(dir, `${m.file}-${i}.ts`);
            writeFileSync(file, broken);
            const mod: unknown = await import(file);
            const suite =
                m.file === "judgements" ? claimsSuite(mod as Judging) : sidesSuite(mod as Sides);
            const hit = suite.find(([, msg]) => msg === m.test);
            say(hit !== undefined && !hit[0], `breaking "${m.rule}" is caught`);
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
