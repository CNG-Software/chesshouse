// The Analysis board's gate: the diagram reader (packages/scan) still reads its test pictures as
// well as when it was measured, its network code still agrees with the network as it was trained, and the
// vectors the iPhone app is held to (fixtures/analysis-vectors.json, fixtures/scan/reads.json)
// are what the web code answers now. Then it breaks each on purpose and confirms it's caught.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MODEL_VERSION, flatten, readBoard, type BoardRead } from "../packages/scan/src/index";
import { CLASSES, LABELS, classify, type Model } from "../packages/scan/src/net";
import { ANALYSIS_VECTORS_PATH, renderAnalysisVectors } from "./gen-analysis-vectors";
import {
    READS_PATH,
    SCAN_DIR,
    buildReads,
    loadModel,
    pictures,
    readPgm,
    renderReads,
} from "./lib/scan-fixtures";

let failed = 0;
function check(ok: boolean, what: string) {
    console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
    if (!ok) failed++;
}

const ROOT = join(import.meta.dirname, "..");
const MODEL_DIR = join(ROOT, "packages/scan/model");
const model = loadModel();

// What the reader must keep to, as measured. Raise these when it gets better; never lower them to
// pass.
const MOST_WRONG = 0; // wrong squares over all the pictures
const LEAST_EXACT = 17; // of the 17 with a board

const squares = (placement: string) =>
    [...placement].flatMap((c) => (c === "/" ? [] : /\d/.test(c) ? Array(+c).fill("1") : [c]));

type Reader = (name: string) => Pick<BoardRead, "found" | "placement" | "reliable">;

function levels(read: Reader, of = pictures()): string[] {
    const problems: string[] = [];
    let exact = 0;
    let wrong = 0;
    for (const { name, position } of of) {
        const r = read(name);
        if (r.found !== (position !== null)) problems.push(`${name}: found is ${r.found}`);
        if (position === null) {
            if (r.reliable) problems.push(`${name}: reliable without a board`);
            continue;
        }
        const truth = squares(position);
        const n = squares(r.placement).filter((c, i) => c !== truth[i]).length;
        wrong += n;
        if (n === 0) exact++;
        else if (r.reliable) problems.push(`${name}: ${n} wrong squares and no warning`);
    }
    if (exact < LEAST_EXACT) problems.push(`only ${exact} boards fully right`);
    if (wrong > MOST_WRONG) problems.push(`${wrong} squares wrong`);
    return problems;
}

// The boards read at corners placed by hand must be fully right: the pictures were chosen for it.
type Placed = ReturnType<typeof buildReads>["placed"][number];
function placedProblems(placed: Placed[]): string[] {
    const truth = new Map(pictures().map((p) => [p.name, p.position]));
    return placed.flatMap(({ name, read }, i) => {
        const position = truth.get(name);
        if (!position || !read.found) return [];
        const right = squares(position);
        const n = squares(read.placement).filter((c, s) => c !== right[s]).length;
        return n ? [`${name} (${i}): ${n} squares wrong`] : [];
    });
}

// The largest difference between our network code and the trained network (network.json).
function networkGap(m: Model): number {
    const doc = JSON.parse(readFileSync(join(SCAN_DIR, "network.json"), "utf8")) as {
        board: string;
        probs: number[];
    };
    const p = classify(m, Float32Array.from(Buffer.from(doc.board, "base64")));
    return Math.max(...doc.probs.map((v, i) => Math.abs(v - p[i]!)));
}
const CLOSE = 0.01; // 16-bit weights against 32-bit

const file = readFileSync(join(MODEL_DIR, "tiles.bin"));
const hash = createHash("sha256").update(file).digest("hex");
const names = (version: string) => version === hash.slice(0, 8);
check(names(MODEL_VERSION), "MODEL_VERSION names the model file");
check(existsSync(join(MODEL_DIR, "LICENSE")), "the model's licence is beside it");
check(networkGap(model) < CLOSE, "our network code answers as the trained network does");

// Every picture is read once (buildReads); the checks below share the answers.
const doc = buildReads();
const answers = new Map(doc.reads.map((r) => [r.name, r.read]));
const problems = levels((name) => answers.get(name)!);
check(problems.length === 0, `the test pictures read as measured ${problems.join("; ")}`);

const byHand = placedProblems(doc.placed);
const missed = doc.placed.filter((p) => !p.read.found).length;
check(byHand.length === 0, `corners placed by hand are moved onto the board ${byHand.join("; ")}`);
check(missed === 1, "only the crossed corners are refused");

const stale = (path: string, text: string) => readFileSync(path, "utf8") !== text;
const vectors = renderAnalysisVectors();
const reads = renderReads(doc);
check(!stale(ANALYSIS_VECTORS_PATH, vectors), "analysis vectors are current (pnpm vectors)");
check(!stale(READS_PATH, reads), "diagram reads are current (pnpm vectors)");

// --- Broken on purpose ---
const caught = (ok: boolean, what: string) => check(ok, `caught: ${what}`);
const broken = (i: number, f: (v: number) => number) =>
    model.map((net) => net.map((layer, k) => (k === i ? layer.map(f) : layer)));
caught(networkGap(broken(4, (v) => -v)) >= CLOSE, "a layer with its sign flipped");
caught(networkGap(broken(9, () => 0)) >= CLOSE, "the last layer's biases lost");
caught(levels((name) => ({ ...answers.get(name)!, reliable: true })).length > 0, "never unsure");
caught(!names(""), "a model version left empty");
const asGiven = doc.placed.map((p): Placed => {
    const [a, b, c, d] = p.given;
    const probs = classify(model, flatten(readPgm(p.name), [a, b, c, d]));
    const labels = Array.from({ length: 64 }, (_, s) => {
        const of = [...probs.subarray(s * CLASSES, (s + 1) * CLASSES)];
        return LABELS[of.indexOf(Math.max(...of))]!;
    });
    const rows = Array.from({ length: 8 }, (_, r) => labels.slice(r * 8, r * 8 + 8).join(""));
    return { ...p, read: { ...p.read, placement: rows.join("/") } };
});
caught(placedProblems(asGiven).length > 0, "corners read exactly where they were put");
const mirrored: Reader = (name) => {
    const img = readPgm(name);
    const data = img.data.map((_, i) => {
        const x = i % img.width;
        return img.data[i - x + img.width - 1 - x]!;
    });
    return readBoard(model, { ...img, data });
};
const one = pictures().filter((p) => p.name === "photo-angled");
caught(
    levels(mirrored, one).some((p) => p.includes("squares wrong")),
    "a mirrored picture",
);
caught(
    levels((name) => ({ ...answers.get(name)!, found: true })).length > 0,
    "a page of text taken for a board",
);
caught(stale(ANALYSIS_VECTORS_PATH, vectors.replace('"O-O"', '"0-0"')), "a changed move name");
caught(stale(READS_PATH, reads.replace('"found": true', '"found": false')), "a changed read");

if (failed) {
    console.error(`check-scan: ${failed} failed`);
    process.exit(1);
}
console.log("check-scan: all passed");
