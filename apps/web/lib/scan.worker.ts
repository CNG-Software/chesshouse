// Reads diagrams off the main thread, so the page stays responsive (a read takes a second or so, a small
// diagram on a large page a few).
// It keeps the picture between messages, so reading again with other corners decodes nothing.
// Only lib/scan.ts talks to it.
import { flatten, parseModel, readBoard, type Gray, type Model } from "@chesshouse/scan";
import { FLAT_SIZE, type Answer, type Request } from "./scan-messages";

let gray: Gray | null = null;
let model: Promise<Model> | null = null;
let latest = 0;

class Outdated extends Error {}

// Fetched once. A failed download is forgotten, so the next request tries again.
function load(url: string): Promise<Model> {
    model ??= fetch(url)
        .then((r) => {
            if (r.status === 404) throw new Outdated();
            if (!r.ok) throw new Error(`the diagram reader answered ${r.status}`);
            return r.arrayBuffer();
        })
        .then(parseModel)
        .catch((e: unknown) => {
            model = null;
            throw e;
        });
    return model;
}

async function answer({ id, picture, model: url, corners }: Request): Promise<Answer | null> {
    if (picture) gray = picture;
    latest = id;
    let weights: Model;
    try {
        weights = await load(url);
    } catch (e) {
        return { id, fault: e instanceof Outdated ? "outdated" : "download" };
    }
    // Replaced by a newer request while the reader was downloading.
    if (id !== latest || !gray) return null;
    try {
        const read = readBoard(weights, gray, corners);
        return {
            id,
            read,
            flat: read.found ? pixels(flatten(gray, read.corners, FLAT_SIZE)) : null,
        };
    } catch {
        return { id, fault: "failed" };
    }
}

// Grey to canvas pixels.
function pixels(grey: Float32Array): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(grey.length * 4);
    for (let i = 0; i < grey.length; i++) {
        out.fill(grey[i]!, i * 4, i * 4 + 3);
        out[i * 4 + 3] = 255;
    }
    return out;
}

self.onmessage = async (e: MessageEvent<Request>) => {
    const a = await answer(e.data);
    if (a) self.postMessage(a, { transfer: "flat" in a && a.flat ? [a.flat.buffer] : [] });
};
