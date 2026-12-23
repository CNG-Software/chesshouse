// Parity vectors for the iOS app's ProgressRules (apps/ios/CONTRACT.md, "Parity vectors").
// apps/web/lib/progress.ts is the reference: this drives its pure exports on a fake clock and
// writes what they return to fixtures/progress-vectors.json, which the Swift tests replay.
// `pnpm vectors` rewrites the file; check-progress fails when it is stale.
//
// Kinds: grade, sequence (ops on a start state, then the end state and checks against it),
// merge, parse, rows (toRow of each line equals `rows`, sorted by line_key; fromRows(rows)
// equals `state`), fromRows (malformed rows, one way only: fromRows(rows) equals `expect`), and
// repertoire (apps/web/lib/repertoire-drill.ts: `fn` is lineWeight, pickLine or continuation).
// progress.ts has no upcomingDue, so checks never carry it.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Line } from "../packages/openings/src/types";
import * as progress from "../apps/web/lib/progress";
import { continuation, lineWeight, pickLine } from "../apps/web/lib/repertoire-drill";
import type { DrillResult, MoveRef, PracticeResult, ProgressState } from "../apps/web/lib/progress";

type Progress = typeof progress;
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Case = { [k: string]: Json };

export const VECTORS_PATH = join(
    dirname(fileURLToPath(import.meta.url)),
    "../fixtures/progress-vectors.json",
);

// --- Fake clock -----------------------------------------------------------------------------
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = Date.parse("2026-03-01T09:00:00.000Z");
const at = (ms = 0) => new Date(T0 + ms);
const iso = (ms = 0) => at(ms).toISOString();

// Learner moves of a made-up Italian line, by ply.
const E4: MoveRef = { ply: 0, uci: "e2e4", san: "e4" };
const NF3: MoveRef = { ply: 2, uci: "g1f3", san: "Nf3" };
const BC4: MoveRef = { ply: 4, uci: "f1c4", san: "Bc4" };
const OO: MoveRef = { ply: 6, uci: "e1g1", san: "O-O" };

const EMPTY: ProgressState = { version: 1, lines: {} };
const CLEAN = { mistakes: 0, revealed: 0 };

// Plain JSON with object keys sorted, so the file only changes when behaviour does.
function canon(v: unknown): Json {
    if (v === null || typeof v !== "object") return v as Json;
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(canon);
    const out: { [k: string]: Json } = {};
    for (const k of Object.keys(v).sort()) {
        const x = (v as Record<string, unknown>)[k];
        if (x !== undefined) out[k] = canon(x);
    }
    return out;
}

export function renderVectors(doc: Json): string {
    return JSON.stringify(doc, null, 2) + "\n";
}

export function buildVectors(p: Progress = progress): Json {
    const cases: Case[] = [];

    // --- Sequences --------------------------------------------------------------------------
    function status(s: ProgressState, key: string, now: Date): Json {
        const st = p.statusOf(s.lines[key], now);
        if (st.kind === "new") return { kind: "new" };
        if (st.kind === "due") return { kind: "due", date: st.since.toISOString() };
        return { kind: "scheduled", date: st.due.toISOString(), state: st.state };
    }
    function check(s: ProgressState, now: Date, extraKeys: string[]): Json {
        const keys = [...Object.keys(s.lines), ...extraKeys].sort();
        return {
            at: now.toISOString(),
            dueKeys: p.dueKeys(s, now),
            troubleSpots: canon(p.troubleSpots(s)),
            status: Object.fromEntries(keys.map((k) => [k, status(s, k, now)])),
        };
    }

    type Builder = {
        readonly s: ProgressState;
        drill(key: string, now: Date, r: DrillResult): void;
        practice(key: string, now: Date, r: PracticeResult): void;
        learned(key: string, now: Date): void;
        opened(slug: string, now: Date): void;
        repertoire(slug: string, on: boolean, now: Date): void;
        dropTrouble(key: string, ply: number, now: Date): void;
        due(key: string): Date; // the line's current due date
    };
    // `run` applies the ops and returns the times to check the end state at.
    function sequence(
        name: string,
        start: ProgressState,
        run: (b: Builder) => Date[],
        extraKeys: string[] = [],
    ): void {
        let s = start;
        const ops: Json[] = [];
        const b: Builder = {
            get s() {
                return s;
            },
            drill(key, now, r) {
                s = p.withDrill(s, key, r, now);
                ops.push({
                    op: "drill",
                    key,
                    at: now.toISOString(),
                    result: canon({ missed: [], played: [], ...r }),
                });
            },
            practice(key, now, r) {
                s = p.withPractice(s, key, r, now);
                ops.push({ op: "practice", key, at: now.toISOString(), result: canon(r) });
            },
            learned(key, now) {
                s = p.withLearned(s, key, now);
                ops.push({ op: "learned", key, at: now.toISOString() });
            },
            opened(slug, now) {
                s = p.withOpened(s, slug, now);
                ops.push({ op: "opened", slug, at: now.toISOString() });
            },
            repertoire(slug, on, now) {
                s = p.withRepertoire(s, slug, on, now);
                ops.push({ op: "repertoire", slug, on, at: now.toISOString() });
            },
            dropTrouble(key, ply, now) {
                s = p.withoutTrouble(s, key, ply, now);
                ops.push({ op: "dropTrouble", key, ply, at: now.toISOString() });
            },
            due(key) {
                const card = s.lines[key]?.card;
                if (!card) throw new Error(`${name}: ${key} has no card`);
                return new Date(card.due);
            },
        };
        const times = run(b);
        cases.push({
            name,
            kind: "sequence",
            start: canon(start),
            ops,
            expect: canon(s),
            checks: times.map((t) => check(s, t, extraKeys)),
        });
    }

    const K = "italian-game/main";
    const K2 = "italian-game/evans";
    const K3 = "caro-kann-defense/advance";
    const before = (d: Date) => new Date(d.getTime() - 1);

    // First drills, one per grade.
    for (const [label, r] of [
        ["clean (Good)", CLEAN],
        ["one mistake (Hard)", { mistakes: 1, revealed: 0 }],
        ["two mistakes (Again)", { mistakes: 2, revealed: 0 }],
        ["a revealed move (Again)", { mistakes: 0, revealed: 1 }],
    ] as const) {
        sequence(
            `first drill, ${label}, sets learnedAt and schedules the card`,
            EMPTY,
            (b) => {
                b.drill(K, at(), { ...r });
                return [at(), before(b.due(K)), b.due(K), at(30 * DAY)];
            },
            ["never/drilled"],
        );
    }

    sequence("learned only: still new, and learning again moves learnedAt", EMPTY, (b) => {
        b.learned(K, at());
        b.learned(K, at(2 * DAY));
        return [at(3 * DAY)];
    });

    sequence("learned, then drilled later: learnedAt stays the learn time", EMPTY, (b) => {
        b.learned(K, at());
        b.drill(K, at(HOUR), CLEAN);
        return [at(HOUR)];
    });

    sequence("clean reviews at each due date space the line out", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        for (let i = 0; i < 7; i++) b.drill(K, b.due(K), CLEAN);
        return [before(b.due(K)), b.due(K)];
    });

    sequence("Hard at each due date", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0 });
        for (let i = 0; i < 5; i++) b.drill(K, b.due(K), { mistakes: 1, revealed: 0 });
        return [b.due(K)];
    });

    sequence("Again at each due date stays in learning", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 3, revealed: 0 });
        for (let i = 0; i < 3; i++) b.drill(K, b.due(K), { mistakes: 2, revealed: 0 });
        return [before(b.due(K))];
    });

    sequence("a lapse after reaching review: relearning, then back to review", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        for (let i = 0; i < 4; i++) b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), { mistakes: 2, revealed: 1 });
        const relearning = before(b.due(K));
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        return [relearning, before(b.due(K)), b.due(K)];
    });

    sequence("a lapse leaves a reviewed line in relearning", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        for (let i = 0; i < 3; i++) b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), { mistakes: 1, revealed: 1 });
        return [before(b.due(K)), b.due(K)];
    });

    sequence("mixed grades: Good, Hard, Again, Good, Good", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.drill(K, b.due(K), { mistakes: 1, revealed: 0 });
        b.drill(K, b.due(K), { mistakes: 0, revealed: 2 });
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        return [b.due(K)];
    });

    sequence("drilled again before it is due", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.drill(K, at(MIN / 2), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, new Date(b.due(K).getTime() - DAY), CLEAN);
        return [at(DAY)];
    });

    sequence("drilled long after it was due", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.drill(K, b.due(K), CLEAN);
        b.drill(K, new Date(b.due(K).getTime() + 20 * DAY), CLEAN);
        b.drill(K, new Date(b.due(K).getTime() + 90 * DAY), { mistakes: 1, revealed: 0 });
        return [b.due(K)];
    });

    // Trouble spots.
    sequence("trouble: misses add a spot and count up; clean passes count", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [NF3], played: [E4, NF3, BC4] });
        b.drill(K, at(HOUR), { mistakes: 1, revealed: 0, missed: [NF3], played: [E4, NF3] });
        b.drill(K, at(2 * HOUR), {
            mistakes: 2,
            revealed: 0,
            missed: [BC4, OO],
            played: [E4, NF3, BC4, OO],
        });
        return [at(2 * HOUR)];
    });

    sequence("trouble: two clean passes resolve a spot and leave a tombstone", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [BC4], played: [E4, NF3, BC4] });
        b.drill(K, at(DAY), { ...CLEAN, played: [E4, NF3, BC4] });
        b.drill(K, at(2 * DAY), { ...CLEAN, played: [E4, NF3, BC4] });
        return [at(2 * DAY)];
    });

    sequence("trouble: a miss after one clean pass restarts the streak", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [BC4], played: [BC4] });
        b.drill(K, at(DAY), { ...CLEAN, played: [BC4] });
        b.drill(K, at(2 * DAY), { mistakes: 1, revealed: 0, missed: [BC4], played: [BC4] });
        b.drill(K, at(3 * DAY), { ...CLEAN, played: [BC4] });
        return [at(3 * DAY)];
    });

    sequence("trouble: a clean drill that passes no spot keeps trouble as it was", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 1, revealed: 0, missed: [OO], played: [OO] });
        b.drill(K, at(DAY), { ...CLEAN, played: [E4, NF3] });
        b.drill(K, at(2 * DAY), CLEAN);
        return [at(2 * DAY)];
    });

    sequence(
        "trouble: a stale spot restarts on a miss and is dropped on a clean pass",
        EMPTY,
        (b) => {
            b.drill(K, at(), {
                mistakes: 2,
                revealed: 0,
                missed: [NF3, BC4],
                played: [NF3, BC4],
            });
            b.drill(K, at(HOUR), { mistakes: 1, revealed: 0, missed: [NF3], played: [NF3] });
            // The lesson changed: ply 2 is now Nc3 and ply 4 is now d4.
            b.drill(K, at(DAY), {
                mistakes: 1,
                revealed: 0,
                missed: [{ ply: 2, uci: "b1c3", san: "Nc3" }],
                played: [
                    { ply: 2, uci: "b1c3", san: "Nc3" },
                    { ply: 4, uci: "d2d4", san: "d4" },
                ],
            });
            return [at(DAY)];
        },
    );

    sequence(
        "trouble: bad refs are ignored, a ply counts once per run, a missed ply isn't clean",
        EMPTY,
        (b) => {
            b.drill(K, at(), {
                mistakes: 3,
                revealed: 0,
                missed: [
                    NF3,
                    NF3,
                    { ply: -1, uci: "a2a3", san: "a3" },
                    { ply: 8, uci: "", san: "" },
                    { ply: 6, uci: "e1g1", san: "" },
                ],
                played: [NF3, NF3, OO],
            });
            b.drill(K, at(DAY), { ...CLEAN, played: [OO, OO, OO] });
            return [at(DAY)];
        },
    );

    sequence("practice: misses and clean passes update spots, never the card", EMPTY, (b) => {
        b.learned(K, at());
        b.drill(K, at(MIN), { mistakes: 2, revealed: 0, missed: [NF3, BC4], played: [NF3, BC4] });
        b.practice(K, at(2 * MIN), { missed: [], played: [NF3, BC4] });
        b.practice(K, at(3 * MIN), { missed: [BC4], played: [NF3, BC4] });
        b.practice(K, at(4 * MIN), { missed: [], played: [NF3] });
        return [at(4 * MIN), b.due(K)];
    });

    sequence("practice: nothing to update leaves the state as it was", EMPTY, (b) => {
        b.drill(K, at(), CLEAN);
        b.practice(K, at(MIN), { missed: [], played: [E4, NF3] });
        b.practice(K2, at(MIN), { missed: [], played: [E4] });
        return [at(MIN)];
    });

    sequence("practice: a miss on an untouched line starts it with only trouble", EMPTY, (b) => {
        b.practice(K, at(), { missed: [OO], played: [OO] });
        return [at()];
    });

    sequence("dropTrouble: one spot, then the last (tombstone), then none", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 2, revealed: 0, missed: [NF3, BC4], played: [NF3, BC4] });
        b.dropTrouble(K, 4, at(HOUR));
        b.dropTrouble(K, 4, at(2 * HOUR));
        b.dropTrouble(K, 2, at(3 * HOUR));
        b.dropTrouble(K, 2, at(4 * HOUR));
        b.dropTrouble(K2, 0, at(4 * HOUR));
        return [at(4 * HOUR)];
    });

    sequence("trouble spots across lines: most missed, then latest, key, ply", EMPTY, (b) => {
        b.drill(K, at(), { mistakes: 2, revealed: 0, missed: [E4, NF3], played: [E4, NF3] });
        b.drill(K2, at(), { mistakes: 1, revealed: 0, missed: [E4], played: [E4] });
        b.drill(K3, at(HOUR), { mistakes: 1, revealed: 0, missed: [BC4], played: [BC4] });
        b.practice(K2, at(2 * HOUR), { missed: [E4], played: [E4] });
        // Same misses and time as italian-game/main's spots: the key breaks the tie.
        b.drill("italian-game/fried-liver", at(), { mistakes: 1, revealed: 0, missed: [OO] });
        return [at(2 * HOUR)];
    });

    // Stars and the last opening.
    sequence("repertoire: star, unstar (tombstone), star again", EMPTY, (b) => {
        b.repertoire("italian-game", true, at());
        b.repertoire("caro-kann-defense", true, at(MIN));
        b.repertoire("italian-game", false, at(DAY));
        b.repertoire("ruy-lopez", false, at(DAY));
        b.repertoire("caro-kann-defense", false, at(2 * DAY));
        b.repertoire("caro-kann-defense", true, at(3 * DAY));
        return [];
    });

    sequence("opened: the latest opening is remembered, lines untouched", EMPTY, (b) => {
        b.learned(K, at());
        b.opened("italian-game", at());
        b.opened("caro-kann-defense", at(DAY));
        return [at(DAY)];
    });

    // Several lines due at once: most overdue first.
    sequence(
        "several lines: due queue most overdue first, statuses",
        EMPTY,
        (b) => {
            b.drill(K, at(), { mistakes: 2, revealed: 0 });
            b.drill(K2, at(MIN), { mistakes: 2, revealed: 0 });
            b.drill(K3, at(2 * MIN), CLEAN);
            for (let i = 0; i < 3; i++) b.drill(K3, b.due(K3), CLEAN);
            b.learned("vienna-game/main", at(DAY));
            return [at(5 * MIN), at(30 * MIN), b.due(K3), at(365 * DAY)];
        },
        ["never/drilled"],
    );

    {
        // Ops keep what they don't touch: start from a state that has everything.
        let start = p.withDrill(EMPTY, K3, { mistakes: 1, revealed: 0, missed: [E4] }, at(-DAY));
        start = p.withRepertoire(start, "caro-kann-defense", true, at(-DAY));
        start = p.withRepertoire(start, "london-system", false, at(-DAY));
        start = p.withOpened(start, "caro-kann-defense", at(-DAY));
        sequence("ops on a full start state keep the rest of it", start, (b) => {
            b.drill(K, at(), CLEAN);
            b.learned(K2, at(MIN));
            b.practice(K3, at(2 * MIN), { missed: [], played: [E4] });
            b.repertoire("italian-game", true, at(3 * MIN));
            return [at(3 * MIN), b.due(K3)];
        });
    }

    // --- Grades -----------------------------------------------------------------------------
    for (const [mistakes, revealed] of [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
        [0, 1],
        [1, 1],
        [0, 3],
        [7, 2],
    ] as const) {
        cases.push({
            name: `grade: ${mistakes} mistakes, ${revealed} revealed`,
            kind: "grade",
            mistakes,
            revealed,
            expect: p.gradeFor(mistakes, revealed),
        });
    }

    // --- Merges -----------------------------------------------------------------------------
    const merge = (name: string, local: ProgressState, remote: ProgressState) =>
        cases.push({
            name,
            kind: "merge",
            local: canon(local),
            remote: canon(remote),
            expect: canon(p.mergeProgress(local, remote)),
        });
    const drilled = (s: ProgressState, key: string, now: Date, r: DrillResult = CLEAN) =>
        p.withDrill(s, key, r, now);
    const early = drilled(p.withLearned(EMPTY, K, at()), K, at(HOUR));
    const late = drilled(early, K, at(3 * DAY), { mistakes: 2, revealed: 0 });

    merge("merge: both empty", EMPTY, EMPTY);
    merge(
        "merge: lines on only one side are kept, both ways",
        early,
        p.withLearned(EMPTY, K2, at()),
    );
    merge("merge: the remote's later drill sets the schedule", early, late);
    merge("merge: the local later drill sets the schedule", late, early);
    merge(
        "merge: equal drill times keep the local schedule",
        drilled(EMPTY, K, at(DAY), CLEAN),
        drilled(EMPTY, K, at(DAY), { mistakes: 1, revealed: 0 }),
    );
    merge(
        "merge: drilled beats never drilled; learnedAt is the earliest",
        p.withLearned(EMPTY, K, at(-5 * DAY)),
        drilled(EMPTY, K, at(DAY)),
    );
    merge(
        "merge: learned on one side only stays learned",
        { version: 1, lines: { [K]: { learnedAt: null, card: null, lastDrill: null } } },
        p.withLearned(EMPTY, K, at(2 * DAY)),
    );
    {
        const spotOld = drilled(EMPTY, K, at(), { mistakes: 1, revealed: 0, missed: [NF3] });
        const spotNew = p.withPractice(spotOld, K, { missed: [BC4], played: [NF3, BC4] }, at(DAY));
        const resolved = p.withPractice(
            p.withPractice(spotOld, K, { missed: [], played: [NF3] }, at(DAY)),
            K,
            { missed: [], played: [NF3] },
            at(2 * DAY),
        );
        merge("merge: the later trouble.at wins whole (remote)", spotOld, spotNew);
        merge("merge: the later trouble.at wins whole (local)", spotNew, spotOld);
        merge("merge: a tombstone beats an older spot", spotOld, resolved);
        merge("merge: an older spot loses to a tombstone", resolved, spotOld);
        merge("merge: trouble on one side only is kept", drilled(EMPTY, K, at(5 * DAY)), spotOld);
        // The schedule and the trouble can come from different sides.
        merge(
            "merge: schedule from one side, trouble from the other",
            drilled(spotNew, K, at(10 * DAY)),
            p.withPractice(
                drilled(spotOld, K, at(4 * DAY)),
                K,
                { missed: [OO], played: [OO] },
                at(20 * DAY),
            ),
        );
        const tie = (m: MoveRef) =>
            p.withPractice(early, K, { missed: [m], played: [m] }, at(2 * DAY));
        merge("merge: equal trouble.at keeps the local trouble", tie(E4), tie(OO));
    }
    {
        const r = (s: ProgressState, slug: string, on: boolean, ms: number) =>
            p.withRepertoire(s, slug, on, at(ms));
        merge(
            "merge: repertoire, the later mark wins per opening; tombstones kept",
            r(r(r(EMPTY, "italian-game", false, 2 * DAY), "ruy-lopez", true, 0), "london", true, 0),
            r(r(r(EMPTY, "italian-game", true, DAY), "ruy-lopez", false, DAY), "vienna", false, 0),
        );
        merge(
            "merge: repertoire, equal times keep the local mark",
            r(EMPTY, "italian-game", false, DAY),
            r(EMPTY, "italian-game", true, DAY),
        );
        merge("merge: repertoire on one side only", EMPTY, r(EMPTY, "vienna", true, DAY));
    }
    {
        const o = (slug: string, ms: number) => p.withOpened(EMPTY, slug, at(ms));
        merge("merge: the later lastOpened wins (remote)", o("italian-game", 0), o("vienna", DAY));
        merge("merge: the later lastOpened wins (local)", o("vienna", DAY), o("italian-game", 0));
        merge("merge: equal lastOpened keeps local", o("vienna", DAY), o("italian-game", DAY));
        merge("merge: lastOpened on one side only", EMPTY, o("italian-game", 0));
    }

    // --- Parse ------------------------------------------------------------------------------
    const parse = (name: string, raw: string | null) =>
        cases.push({ name, kind: "parse", raw, expect: canon(p.parse(raw)) });
    const card = late.lines[K]!.card!;
    const good = late.lines[K]!;
    const J = (v: unknown) => JSON.stringify(v);

    parse("parse: null starts empty", null);
    parse("parse: an empty string starts empty", "");
    parse("parse: junk JSON starts empty", "{not json");
    parse("parse: JSON null starts empty", "null");
    parse("parse: a JSON number starts empty", "7");
    parse("parse: a JSON array starts empty", "[1,2]");
    parse("parse: an unknown version starts empty", J({ version: 2, lines: { [K]: good } }));
    parse("parse: a string version starts empty", J({ version: "1", lines: { [K]: good } }));
    parse("parse: missing lines starts empty", J({ version: 1 }));
    parse("parse: lines that aren't an object start empty", J({ version: 1, lines: "x" }));
    parse("parse: a full state round-trips", J(p.withOpened(late, "italian-game", at(DAY))));
    parse(
        "parse: unknown top-level fields are dropped",
        J({ version: 1, lines: { [K]: good }, theme: "dark", extra: { a: 1 } }),
    );
    parse(
        "parse: junk line values are dropped, good lines kept",
        J({
            version: 1,
            lines: { [K]: good, "a/null": null, "b/num": 7, "c/arr": [], "d/s": "x" },
        }),
    );
    parse(
        "parse: a line's other fields are kept as stored (old elapsed_days, missing keys)",
        J({
            version: 1,
            lines: {
                [K]: { ...good, card: { ...card, elapsed_days: 3 } },
                [K2]: { learnedAt: iso() },
                [K3]: {},
            },
        }),
    );
    parse(
        "parse: lastOpened kept when slug and at are strings (at isn't checked as a date)",
        J({ version: 1, lines: {}, lastOpened: { slug: "vienna", at: "not a date", x: 1 } }),
    );
    for (const [label, lastOpened] of [
        ["a number slug", { slug: 7, at: iso() }],
        ["no at", { slug: "vienna" }],
        ["null", null],
        ["a string", "vienna"],
    ] as const)
        parse(`parse: a malformed lastOpened (${label}) is dropped`, J({ ...EMPTY, lastOpened }));
    parse(
        "parse: malformed repertoire marks are dropped, good ones (and tombstones) kept",
        J({
            version: 1,
            lines: {},
            repertoire: {
                "italian-game": { on: true, at: iso() },
                "ruy-lopez": { on: false, at: iso(DAY) },
                "": { on: true, at: iso() },
                "on-string": { on: "true", at: iso() },
                "at-number": { on: true, at: 5 },
                "no-at": { on: true },
                "is-null": null,
                extra: { on: true, at: iso(), note: "x" },
            },
        }),
    );
    for (const [label, repertoire] of [
        ["an array", [{ on: true, at: iso() }]],
        ["a string", "italian-game"],
        ["empty", {}],
        ["all malformed", { a: { on: 1, at: iso() } }],
    ] as const)
        parse(`parse: repertoire ${label} is left out`, J({ ...EMPTY, repertoire }));
    {
        const mark = { uci: "g1f3", san: "Nf3", misses: 2, clean: 1, at: iso(HOUR) };
        parse(
            "parse: malformed trouble spots are dropped one by one; good ones kept",
            J({
                version: 1,
                lines: {
                    [K]: {
                        ...good,
                        trouble: {
                            at: iso(HOUR),
                            spots: {
                                "2": mark,
                                "4": { ...mark, uci: "f1c4", san: "Bc4", misses: 1, clean: 0 },
                                "6": { ...mark, at: "2026-03-01T10:00:00Z" },
                                x: mark,
                                "-1": mark,
                                "1.5": mark,
                                "8": { ...mark, misses: 0 },
                                "10": { ...mark, misses: 1.5 },
                                "12": { ...mark, clean: 2 },
                                "14": { ...mark, clean: -1 },
                                "16": { ...mark, uci: "" },
                                "18": { ...mark, san: "" },
                                "20": { uci: "e1g1", misses: 1, clean: 0, at: iso() },
                                "22": { ...mark, at: "nope" },
                                "24": { ...mark, misses: "2" },
                                "26": null,
                            },
                        },
                    },
                },
            }),
        );
        parse(
            "parse: an empty spots object is kept (a tombstone)",
            J({ version: 1, lines: { [K]: { ...good, trouble: { at: iso(DAY), spots: {} } } } }),
        );
        parse(
            "parse: a trouble with every spot malformed keeps its at, spots empty",
            J({
                version: 1,
                lines: {
                    [K]: {
                        ...good,
                        trouble: { at: iso(DAY), spots: { "2": { ...mark, misses: 0 } } },
                    },
                },
            }),
        );
        for (const [label, trouble] of [
            ["null", null],
            ["an array", [mark]],
            ["a non-date at", { at: "nope", spots: { "2": mark } }],
            ["a missing at", { spots: { "2": mark } }],
            ["spots an array", { at: iso(), spots: [mark] }],
            ["spots missing", { at: iso() }],
            ["spots null", { at: iso(), spots: null }],
        ] as const)
            parse(
                `parse: a malformed trouble (${label}) is dropped, the line kept`,
                J({ version: 1, lines: { [K]: { ...good, trouble } } }),
            );
    }

    // --- Rows -------------------------------------------------------------------------------
    const byKey = (a: { line_key: string }, b: { line_key: string }) =>
        a.line_key < b.line_key ? -1 : a.line_key > b.line_key ? 1 : 0;
    function rows(name: string, state: ProgressState, lastOpened: unknown, repertoire: unknown) {
        const rs = Object.entries(state.lines)
            .map(([k, l]) => p.toRow(k, l))
            .sort(byKey);
        cases.push({
            name,
            kind: "rows",
            state: canon(state),
            rows: canon(rs),
            lastOpened: canon(lastOpened ?? null),
            repertoire: canon(repertoire ?? null),
        });
    }
    {
        let s = p.withDrill(
            p.withLearned(EMPTY, K, at()),
            K,
            { mistakes: 1, revealed: 0, missed: [NF3] },
            at(HOUR),
        );
        s = p.withLearned(s, K2, at(DAY));
        s = p.withPractice(
            p.withPractice(
                p.withDrill(s, K3, { mistakes: 1, revealed: 0, missed: [E4] }, at(DAY)),
                K3,
                { missed: [], played: [E4] },
                at(2 * DAY),
            ),
            K3,
            { missed: [], played: [E4] },
            at(3 * DAY),
        );
        s = p.withOpened(s, "italian-game", at(3 * DAY));
        s = p.withRepertoire(
            p.withRepertoire(s, "italian-game", true, at()),
            "vienna",
            false,
            at(),
        );
        rows(
            "rows: lines with a card, learned only, and a tombstone",
            s,
            s.lastOpened,
            s.repertoire,
        );
        rows("rows: no lines, no lastOpened, no repertoire", EMPTY, null, null);
        rows(
            "rows: trouble only (practised, never drilled)",
            p.withPractice(EMPTY, K, { missed: [OO], played: [OO] }, at()),
            null,
            null,
        );
    }

    // --- fromRows: malformed rows, one way ---------------------------------------------------
    const fromRows = (name: string, rs: unknown[], lastOpened: unknown, repertoire: unknown) =>
        cases.push({
            name,
            kind: "fromRows",
            rows: canon(rs),
            lastOpened: canon(lastOpened ?? null),
            repertoire: canon(repertoire ?? null),
            expect: canon(p.fromRows(rs, lastOpened, repertoire)),
        });
    {
        const row = p.toRow(K, good);
        const mark = { uci: "g1f3", san: "Nf3", misses: 1, clean: 0, at: iso() };
        fromRows(
            "fromRows: card and last drill are kept only together, and only with ISO dates",
            [
                { ...row, line_key: "a/both" },
                { ...row, line_key: "b/no-drill", last_drill: null },
                { ...row, line_key: "c/no-card", card: null },
                { ...row, line_key: "d/bad-due", card: { ...card, due: "never" } },
                { ...row, line_key: "e/bad-drill-at", last_drill: { ...row.last_drill!, at: "x" } },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: an empty line_key is skipped; a repeated key keeps the last row",
            [
                { ...row, line_key: "" },
                { ...row, line_key: K, learned_at: iso(-DAY) },
                { ...row, line_key: K, learned_at: iso(-2 * DAY) },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: a non-date learned_at becomes null",
            [
                { ...row, line_key: K, learned_at: "yesterday" },
                { ...row, line_key: K2, learned_at: "" },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: malformed trouble is dropped, malformed spots one by one",
            [
                { ...row, line_key: "a/bad-at", trouble: { at: "nope", spots: { "2": mark } } },
                {
                    ...row,
                    line_key: "b/spots",
                    trouble: {
                        at: iso(),
                        spots: { "2": mark, "4": { ...mark, clean: 2 }, x: mark },
                    },
                },
                { ...row, line_key: "c/tomb", trouble: { at: iso(), spots: {} } },
            ],
            null,
            null,
        );
        fromRows(
            "fromRows: a lastOpened with a non-date at is dropped (unlike parse)",
            [],
            { slug: "vienna", at: "not a date" },
            null,
        );
        fromRows(
            "fromRows: a good lastOpened and repertoire are kept; bad marks dropped",
            [],
            { slug: "vienna", at: iso(DAY) },
            {
                vienna: { on: true, at: iso() },
                "ruy-lopez": { on: false, at: iso(DAY) },
                "": { on: true, at: iso() },
            },
        );
        fromRows("fromRows: an all-off repertoire stays (tombstones)", [], null, {
            vienna: { on: false, at: iso() },
        });
    }

    // --- Repertoire drill (lib/repertoire-drill.ts) -----------------------------------------
    // lineWeight: how likely a line is to be picked, from its status and last drill.
    const weight = (name: string, state: ProgressState, key: string, now: Date) =>
        cases.push({
            name,
            kind: "repertoire",
            fn: "lineWeight",
            state: canon(state),
            key,
            at: now.toISOString(),
            expect: lineWeight(state, key, now),
        });
    // pickLine: `rand` returns the listed values in order; `expect` is the picked key.
    const pick = (
        name: string,
        state: ProgressState,
        keys: string[],
        now: Date,
        rands: number[],
        avoid: string | null,
    ) => {
        let i = 0;
        const rand = () => {
            const r = rands[i++];
            if (r === undefined) throw new Error(`${name}: rand called too often`);
            return r;
        };
        const got = pickLine(
            keys.map((key) => ({ key })),
            state,
            now,
            rand,
            avoid ?? undefined,
        );
        cases.push({
            name,
            kind: "repertoire",
            fn: "pickLine",
            state: canon(state),
            keys,
            at: now.toISOString(),
            rand: rands,
            avoid,
            expect: got?.key ?? null,
        });
    };
    // continuation: lines as UCI moves; `expect` is the index of the continuing line.
    const cont = (name: string, lines: string[][], played: string[], uci: string) => {
        // Only each step's uci is read.
        const cands: { index: number; line: Pick<Line, "steps"> }[] = lines.map((moves, index) => ({
            index,
            line: { steps: moves.map((uci) => ({ uci }) as Line["steps"][number]) },
        }));
        cases.push({
            name,
            kind: "repertoire",
            fn: "continuation",
            lines,
            played,
            uci,
            expect: continuation(cands, played, uci)?.index ?? null,
        });
    };
    {
        const clean = drilled(EMPTY, K, at());
        const hard = drilled(EMPTY, K, at(), { mistakes: 1, revealed: 0 });
        const shown = drilled(EMPTY, K, at(), { mistakes: 0, revealed: 1 });
        const dueOf = (s: ProgressState) => new Date(s.lines[K]!.card!.due);
        weight("lineWeight: a line never touched is new", EMPTY, K, at());
        weight(
            "lineWeight: learned but never drilled is new",
            p.withLearned(EMPTY, K, at()),
            K,
            at(HOUR),
        );
        weight("lineWeight: clean, before it's due", clean, K, before(dueOf(clean)));
        weight("lineWeight: clean, the moment it's due", clean, K, dueOf(clean));
        weight("lineWeight: clean, long overdue", clean, K, at(60 * DAY));
        weight("lineWeight: a mistake last time, scheduled", hard, K, before(dueOf(hard)));
        weight("lineWeight: a mistake last time, due", hard, K, at(60 * DAY));
        weight("lineWeight: a shown move last time, scheduled", shown, K, before(dueOf(shown)));
        weight("lineWeight: a shown move last time, due", shown, K, at(60 * DAY));
        weight(
            "lineWeight: a last drill with no card (new, shaky)",
            {
                version: 1,
                lines: {
                    [K]: {
                        learnedAt: null,
                        card: null,
                        lastDrill: { at: iso(), mistakes: 2, revealed: 0 },
                    },
                },
            },
            K,
            at(),
        );
        weight(
            "lineWeight: practice alone doesn't make a line shaky",
            p.withPractice(EMPTY, K, { missed: [OO], played: [OO] }, at()),
            K,
            at(HOUR),
        );

        // K due (4), K2 new (2), K3 scheduled (1): 7 in all.
        const now = at(30 * DAY);
        const pool = drilled(drilled(EMPTY, K, at()), K3, now);
        const keys = [K, K2, K3];
        for (const r of [0, 0.3, 0.5, 4 / 7, 0.6, 6 / 7, 0.99]) {
            pick(`pickLine: rand ${r}`, pool, keys, now, [r], null);
        }
        for (const r of [0, 0.5, 2 / 3, 0.7, 0.99]) {
            pick(`pickLine: rand ${r}, avoiding the due line`, pool, keys, now, [r], K);
        }
        pick("pickLine: avoiding a key that isn't a candidate", pool, keys, now, [0.99], "x/y");
        pick(
            "pickLine: a single candidate is picked even when avoided",
            pool,
            [K2],
            now,
            [0.5],
            K2,
        );
        pick("pickLine: two candidates, one avoided", pool, [K, K3], now, [0], K);
        pick("pickLine: no candidates", pool, [], now, [], null);
        pick("pickLine: no candidates, with an avoid key", pool, [], now, [], K);
        // Both scheduled: K2 shaky (3), K3 clean (1). 0.6 of 4 lands on K2; of 2 it wouldn't.
        const shaky = drilled(drilled(EMPTY, K3, now), K2, now, { mistakes: 1, revealed: 0 });
        pick("pickLine: a shaky line weighs more", shaky, [K2, K3], now, [0.6], null);

        const italian = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"];
        const ruy = ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"];
        const sicilian = ["e2e4", "c7c5", "g1f3"];
        const qgd = ["d2d4", "d7d5"];
        const lines = [italian, ruy, sicilian, qgd];
        cont("continuation: the first move of the first matching line", lines, [], "e2e4");
        cont("continuation: a first move only a later line plays", lines, [], "d2d4");
        cont(
            "continuation: the move picks between lines sharing a start",
            lines,
            italian.slice(0, 4),
            "f1b5",
        );
        cont("continuation: the same start, the other move", lines, italian.slice(0, 4), "f1c4");
        cont("continuation: switching to another line", lines, ["e2e4", "c7c5"], "g1f3");
        cont("continuation: no line plays the move", lines, ["e2e4", "e7e5"], "d2d4");
        cont("continuation: the played moves match no line", lines, ["e2e4", "e7e6"], "g1f3");
        cont("continuation: past the end of every line", lines, qgd, "c2c4");
        cont("continuation: past the end of the italian", lines, italian, "e1g1");
        cont("continuation: no lines", [], [], "e2e4");
    }

    return { version: 1, generatedBy: "scripts/gen-progress-vectors.ts", cases };
}

// A rows case is only valid if progress.ts itself round-trips it: fromRows(rows) is the state.
// Returns the names of rows cases that don't.
export function rowsProblems(doc: Json, p: Progress = progress): string[] {
    type RowsCase = { name: string; kind: string; [k: string]: Json };
    return (doc as { cases: RowsCase[] }).cases
        .filter((c) => c.kind === "rows")
        .filter(
            (c) =>
                JSON.stringify(
                    canon(p.fromRows(c.rows as unknown[], c.lastOpened, c.repertoire)),
                ) !== JSON.stringify(c.state),
        )
        .map((c) => c.name);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const doc = buildVectors();
    const bad = rowsProblems(doc);
    if (bad.length) throw new Error(`rows cases that don't round-trip: ${bad.join("; ")}`);
    writeFileSync(VECTORS_PATH, renderVectors(doc));
    const cases = (doc as { cases: { kind: string }[] }).cases;
    const kinds = new Map<string, number>();
    for (const c of cases) kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1);
    console.log(
        `wrote ${cases.length} parity vectors (${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")})`,
    );
}
