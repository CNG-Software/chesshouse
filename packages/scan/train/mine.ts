// Finds the diagrams at the places spots.py names, with the shipped finder, and writes where each
// lies and what the shipped reader (or MODEL) sees on it: one JSON line a diagram.
// tsx mine.ts SPOTS.jsonl OUT.jsonl SHARE/OF   (SHARE/OF: this process's share of the pages)
import { appendFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const SRC = process.env.SCAN_SRC ?? new URL("../src/", import.meta.url).pathname;
const { parseModel, readBoard } = await import(pathToFileURL(SRC + "index.ts").href);
const { sideOf } = await import(pathToFileURL(SRC + "quad.ts").href);
// SHARP: where sharp is installed, if not beside this file.
const sharp = createRequire(import.meta.url)(process.env.SHARP ?? "sharp");
type Gray = { data: Float32Array; width: number; height: number };

const file = readFileSync(process.env.MODEL ?? SRC + "../model/tiles.bin");
const model = parseModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const [spots, out, share] = process.argv.slice(2);
const [mine, of] = share!.split("/").map(Number);
const pages = readFileSync(spots!, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { page: string; spots: number[][] });

async function gray(path: string): Promise<Gray> {
    const { data, info } = await sharp(path)
        .removeAlpha()
        .toColourspace("srgb")
        .raw()
        .toBuffer({ resolveWithObject: true });
    const g = new Float32Array(info.width * info.height);
    const n = info.channels;
    for (let i = 0; i < g.length; i++)
        g[i] =
            n < 3
                ? data[i * n]
                : 0.299 * data[i * n] + 0.587 * data[i * n + 1] + 0.114 * data[i * n + 2];
    return { data: g, width: info.width, height: info.height };
}
function crop(g: Gray, x0: number, y0: number, w: number, h: number): Gray {
    const data = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
        data.set(g.data.subarray((y0 + y) * g.width + x0, (y0 + y) * g.width + x0 + w), y * w);
    return { data, width: w, height: h };
}
for (let i = mine!; i < pages.length; i += of!) {
    const { page, spots } = pages[i]!;
    const g = await gray(page);
    const seen: { x: number; y: number }[] = [];
    for (const [x, y, n] of spots) {
        const m = n! * 0.25;
        const x0 = Math.max(0, Math.floor(x! - m)),
            y0 = Math.max(0, Math.floor(y! - m));
        const x1 = Math.min(g.width, Math.ceil(x! + n! + m)),
            y1 = Math.min(g.height, Math.ceil(y! + n! + m));
        const read = readBoard(model, crop(g, x0, y0, x1 - x0, y1 - y0));
        if (!read.found) continue;
        const corners = read.corners.map((p: any) => ({
            x: +(p.x + x0).toFixed(2),
            y: +(p.y + y0).toFixed(2),
        }));
        const at = { x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 };
        if (seen.some((s) => Math.hypot(s.x - at.x, s.y - at.y) < n! / 2)) continue;
        seen.push(at);
        // `placement` was turned if the diagram was drawn from Black's side; the corners weren't.
        appendFileSync(
            out!,
            JSON.stringify({
                page,
                corners,
                placement: read.placement,
                fromBlack: read.fromBlack,
                sure: read.sure.map((v: number) => +v.toFixed(3)),
                side: Math.round(sideOf(corners)),
            }) + "\n",
        );
    }
}
