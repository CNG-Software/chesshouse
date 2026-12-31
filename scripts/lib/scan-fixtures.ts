// The diagram reader's test pictures (fixtures/scan): 8-bit grey PGM files, which need no image
// decoder, so the Swift tests read the same ones on Linux. pictures.json says what stands on
// each (labelled by hand; null: no board). The book pages are from works published before 1929.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseModel, readBoard, type Gray, type Quad } from "../../packages/scan/src/index";

const ROOT = join(import.meta.dirname, "../..");
export const SCAN_DIR = join(ROOT, "fixtures/scan");
export const READS_PATH = join(SCAN_DIR, "reads.json");

export function loadModel() {
    const file = readFileSync(join(ROOT, "packages/scan/model/tiles.bin"));
    return parseModel(new Uint8Array(file).buffer);
}

export function readPgm(name: string): Gray {
    const file = readFileSync(join(SCAN_DIR, `${name}.pgm`));
    const head = /^P5\n(\d+) (\d+)\n255\n/.exec(file.subarray(0, 32).toString("latin1"));
    if (!head) throw new Error(`${name}.pgm isn't a fixture picture`);
    const [width, height] = [Number(head[1]), Number(head[2])];
    return { data: Float32Array.from(file.subarray(head[0].length)), width, height };
}

export type Picture = { name: string; about: string; position: string | null };
export const pictures = (): Picture[] =>
    JSON.parse(readFileSync(join(SCAN_DIR, "pictures.json"), "utf8")) as Picture[];

const round = (v: number, places: number) => Number(v.toFixed(places));

// What the reader answers for a picture, as the Swift twin must (reads.json).
export function readOf(
    model: ReturnType<typeof loadModel>,
    name: string,
    corners?: Quad,
    read = readBoard,
) {
    const r = read(model, readPgm(name), corners);
    return {
        found: r.found,
        placement: r.placement,
        fromBlack: r.fromBlack,
        reliable: r.reliable,
        corners: r.corners.map((p) => [round(p.x, 2), round(p.y, 2)]),
        sure: r.sure.map((s) => round(s, 3)),
    };
}

// Corners a user might place by hand: each up to `off` pixels away from the board's, starting
// from another corner. `turn` varies the directions, so the cases differ.
export function roughCorners(corners: number[][], off: number, turn: number): Quad {
    const p = corners.map(([x, y], i) => {
        const angle = turn + i * 2.4;
        const far = off * (1 - i * 0.2);
        return {
            x: round(x! + far * Math.cos(angle), 2),
            y: round(y! + far * Math.sin(angle), 2),
        };
    });
    return [p[1]!, p[2]!, p[3]!, p[0]!];
}

// Pixels off, on pictures whose squares are 30 to 45 px: from nearly right to about a square.
const PLACED: [name: string, off: number][] = [
    ["book-capa-37a", 5],
    ["book-capa-72", 20],
    ["book-lask-72", 30],
    ["book-turned", 15],
    ["book-head-down", 25],
    ["print-hatched", 30],
    ["photo-angled", 10],
    ["photo-angled-2", 30],
    ["photo-endgame", 20],
    ["photo-endgame", 60],
    ["no-board", 20],
];

export function buildReads() {
    const model = loadModel();
    const reads = pictures().map(({ name }) => ({ name, read: readOf(model, name) }));
    const placed = PLACED.map(([name, off], i) => {
        const corners = roughCorners(reads.find((r) => r.name === name)!.read.corners, off, i);
        return { name, given: corners, read: readOf(model, name, corners) };
    });
    // Two corners the wrong way round: no board, whatever is under them.
    const [a, b, c, d] = placed[0]!.given;
    const crossed: Quad = [a, c, b, d];
    const { name } = placed[0]!;
    placed.push({ name, given: crossed, read: readOf(model, name, crossed) });
    return { version: 1, generatedBy: "scripts/lib/scan-fixtures.ts", reads, placed };
}

export const renderReads = (doc = buildReads()) => `${JSON.stringify(doc, null, 1)}\n`;
