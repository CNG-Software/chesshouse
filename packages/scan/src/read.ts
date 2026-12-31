// A picture of a printed chess diagram -> the position on it. Everything happens on the device.
// Swift twin: apps/ios/Chesshouse/Scan/BoardReader.swift, held to the same answers by
// fixtures/scan/.
import { CLASSES, LABELS, classify, type Model } from "./net";
import { flatten, isConvex, patternFit, refine, seeds, shifted, sideOf, turned } from "./quad";
import { SURE, type BoardRead, type Gray, type Quad } from "./types";

const FITS = 0.9; // patternFit from which a place is a board
const REACH = 1.75; // squares a corner placed by hand may be moved
const SMALLEST_BOARD = 32; // pixels a side
const LEGIBLE = 0.75; // mean sureness of all 64 squares: boards read at 0.85 and up, text at 0.5
const PERFECT = 1.24; // no place fits better than this
const CONFIDENT = 0.9; // mean sureness of the pieces from which a read needs no look upside down
const MAYBE_KING = 0.15; // the least likelihood at which a missing king is put on a square
const PAWNS = [LABELS.indexOf("P"), LABELS.indexOf("p")];
const KINGS = [LABELS.indexOf("K"), LABELS.indexOf("k")];

// `mean` is how sure the pieces are on average: empty squares look the same either way up.
type Named = { labels: number[]; sure: number[]; mean: number };

// The likeliest piece on each square that the rules of chess allow: no pawn on the end ranks, at
// most one king a side, and a side without one gets it where the networks nearly saw it.
// Diagrams without kings exist (teaching positions), so none is invented.
function name(p: Float32Array): Named {
    const like = (s: number, c: number) => p[s * CLASSES + c]!;
    const allowed = (s: number, c: number) => !PAWNS.includes(c) || (s >= 8 && s < 56);
    const best = (s: number, not: number[]) => {
        let top = 0;
        for (let c = 1; c < CLASSES; c++) {
            if (!not.includes(c) && allowed(s, c) && like(s, c) > like(s, top)) top = c;
        }
        return top;
    };
    const labels = Array.from({ length: 64 }, (_, s) => best(s, []));
    for (const king of KINGS) {
        // The square where a king fits best, compared with what else stands there. Never where the
        // other king already is: this one's own square would lose its king for nothing.
        let at = -1;
        let gain = -Infinity;
        for (let s = 0; s < 64; s++) {
            if (labels[s] !== king && KINGS.includes(labels[s]!)) continue;
            const g = Math.log((like(s, king) + 1e-6) / (like(s, best(s, KINGS)) + 1e-6));
            if (g > gain) {
                gain = g;
                at = s;
            }
        }
        for (let s = 0; s < 64; s++) if (labels[s] === king && s !== at) labels[s] = best(s, KINGS);
        if (like(at, king) >= MAYBE_KING) labels[at] = king;
    }
    const sure = labels.map((c, s) => like(s, c));
    const pieces = sure.filter((_, s) => labels[s] !== 0);
    const mean = pieces.length ? pieces.reduce((a, b) => a + b, 0) / pieces.length : 0;
    return { labels, sure, mean };
}

function placementOf(labels: number[]): string {
    const rows = Array.from({ length: 8 }, (_, r) =>
        labels
            .slice(r * 8, r * 8 + 8)
            .map((c) => LABELS[c]!)
            .join(""),
    );
    return rows.join("/").replace(/1+/g, (run) => String(run.length));
}

// White's pawns stand lower than Black's in a diagram drawn from White's side.
function drawnFromBlack(labels: number[]): boolean {
    const rows = PAWNS.map((pawn) => labels.flatMap((c, s) => (c === pawn ? [s >> 3] : [])));
    if (rows.some((r) => !r.length)) return false;
    const [white, black] = rows.map((r) => r.reduce((a, b) => a + b, 0) / r.length);
    return white! < black!;
}

function readAt(model: Model, img: Gray, quad: Quad): Named & { quad: Quad } {
    return { ...name(classify(model, flatten(img, quad))), quad };
}

const sureness = (n: Named) => n.sure.reduce((a, b) => a + b, 0) / 64;

const UNREADABLE = 0.6; // no board either way up
const LOOKS = 16; // squares compared for the upside-down check

// Reads the board at `quad` as it stands and, unless that is clearly right, upside down (a book
// photographed from across the table): pieces standing on their heads are read less surely, so
// some of the squares with pieces decide. A picture on its side needs nothing more here: the
// finder has already turned it a quarter, one way or the other.
function readTurned(model: Model, img: Gray, quad: Quad): Named & { quad: Quad } {
    const first = readAt(model, img, quad);
    if (first.mean >= CONFIDENT || isEmpty(first) || sureness(first) < UNREADABLE) return first;
    const pieces = first.labels.flatMap((c, s) => (c === 0 ? [] : [s]));
    const step = Math.max(1, pieces.length / LOOKS);
    const some = pieces.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step));
    const over = turned(quad, 2);
    const p = classify(
        model,
        flatten(img, over),
        some.map((s) => 63 - s),
    );
    let upright = 0;
    let headDown = 0;
    for (const s of some) {
        upright += first.sure[s]!;
        const at = (63 - s) * CLASSES;
        headDown += Math.max(...p.subarray(at, at + CLASSES));
    }
    return headDown > upright ? readAt(model, img, over) : first;
}

// More than text is ever taken for: both kings, or a handful of pieces (a king in an unfamiliar
// typeface may be read as something else).
const isPosition = (n: Named) =>
    KINGS.every((k) => n.labels.includes(k)) || n.labels.filter((c) => c !== 0).length >= HANDFUL;
const HANDFUL = 5;

const isEmpty = (n: Named) => n.labels.every((c) => c === 0);

function toRead(n: Named & { quad: Quad }, found: boolean): BoardRead {
    const fromBlack = drawnFromBlack(n.labels);
    const labels = fromBlack ? [...n.labels].reverse() : n.labels;
    const sure = fromBlack ? [...n.sure].reverse() : n.sure;
    const oneKing = KINGS.every((k) => labels.filter((c) => c === k).length === 1);
    return {
        found,
        corners: n.quad,
        placement: placementOf(labels),
        fromBlack,
        sure,
        reliable: found && oneKing && sure.every((s) => s >= SURE),
    };
}

// The picture with a place painted out, so the next search looks elsewhere.
function without(img: Gray, quad: Quad): Gray {
    const xs = quad.map((p) => p.x);
    const ys = quad.map((p) => p.y);
    const data = Float32Array.from(img.data);
    const left = Math.max(0, Math.floor(Math.min(...xs)));
    const right = Math.min(img.width, Math.ceil(Math.max(...xs)));
    const bottom = Math.min(img.height, Math.ceil(Math.max(...ys)));
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < bottom; y++) {
        data.fill(128, y * img.width + left, y * img.width + right);
    }
    return { ...img, data };
}

type Place = { quad: Quad; fit: number };

// A place moved to the neighbouring one, a square over, for as long as that fits better.
function settle(img: Gray, place: Place): Place {
    let best = place;
    for (let n = 0; n < 3; n++) {
        const next = shifted(best.quad)
            .map((quad) => refine(img, quad))
            .reduce((a, b) => (b.fit > a.fit ? b : a));
        if (next.fit <= best.fit + 0.005) break;
        best = next;
    }
    return best;
}

// The likeliest place among some seeds: the first that fits like a board, else the best.
function choose(img: Gray, from: Place[]): Place | null {
    let best: Place | null = null;
    for (const seed of from) {
        const r = refine(img, seed.quad);
        if (!best || r.fit > best.fit) best = r;
        if (best.fit >= FITS) break;
    }
    if (!best || best.fit < FITS || best.fit >= PERFECT) return best;
    return settle(img, best);
}

const findLarge = (img: Gray) => choose(img, seeds(img).slice(0, 3));

// A part of the picture.
function cut(img: Gray, left: number, top: number, width: number, height: number): Gray {
    const data = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        const row = (top + y) * img.width + left;
        data.set(img.data.subarray(row, row + width), y * width);
    }
    return { data, width, height };
}

// A diagram that is small on its page: the same search in nine overlapping parts of the picture,
// each half its size.
function findSmall(img: Gray): Place | null {
    const w = Math.floor(img.width / 2);
    const h = Math.floor(img.height / 2);
    const parts: { part: Gray; left: number; top: number; seed: Place }[] = [];
    for (let i = 0; i < 9; i++) {
        const left = Math.floor((img.width - w) * ((i % 3) / 2));
        const top = Math.floor((img.height - h) * (Math.floor(i / 3) / 2));
        const part = cut(img, left, top, w, h);
        const seed = seeds(part, [0, -4, 4])[0];
        if (seed) parts.push({ part, left, top, seed });
    }
    parts.sort((a, b) => b.seed.fit - a.seed.fit);
    const found = parts.slice(0, 3).map(({ part, left, top, seed }): Place => {
        // Refined within its part, which keeps the detail a whole page would lose.
        const r = refine(part, seed.quad);
        return { quad: moved(r.quad, left, top), fit: r.fit };
    });
    const best = found.sort((a, b) => b.fit - a.fit)[0];
    if (!best || best.fit < FITS) return null;
    return best.fit >= PERFECT ? best : settle(img, best);
}

// Corners placed by hand, moved onto the board they surround: from where they are, or else by
// looking for a board in that part of the picture. Only that part is used, since a copy of a whole
// page is too small to show a small diagram's hatching. Left as they are when no board is close
// by: the user can see something the search can't.
function snapped(img: Gray, corners: Quad): Quad {
    const most = (sideOf(corners) / 8) * REACH;
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const left = Math.max(0, Math.floor(Math.min(...xs) - most));
    const top = Math.max(0, Math.floor(Math.min(...ys) - most));
    const w = Math.min(img.width, Math.ceil(Math.max(...xs) + most)) - left;
    const h = Math.min(img.height, Math.ceil(Math.max(...ys) + most)) - top;
    const upright = patternFit(img, corners) < 0 ? turned(corners, 1) : corners;
    if (Math.min(w, h) < SMALLEST_BOARD) return upright;

    const part = cut(img, left, top, w, h);
    const placed = moved(upright, -left, -top);
    const close = (p: Place | null): p is Place =>
        p !== null &&
        p.fit >= FITS &&
        p.quad.every((c) => placed.some((q) => Math.hypot(c.x - q.x, c.y - q.y) <= most));
    const near = refine(part, placed);
    if (close(near) && near.fit >= PERFECT) return moved(near.quad, left, top);
    const best = [near, findLarge(part)].filter(close).sort((a, b) => b.fit - a.fit)[0];
    return best ? moved(best.quad, left, top) : upright;
}

const moved = (q: Quad, x: number, y: number): Quad =>
    q.map((p) => ({ x: p.x + x, y: p.y + y })) as Quad;

const legible = (n: Named) => sureness(n) >= LEGIBLE;

// Reads the diagram in a picture. With `corners` (the user placed them) that place is read, moved
// onto a board seen right there (fingers are a square or so off); without, the board is looked for.
//
// A picture or a set of corners too small to hold 64 squares is no board: the search's steps are
// fractions of a square, so they would shrink to nothing and never end. Nor are corners that don't
// make a convex shape in their order.
export function readBoard(model: Model, img: Gray, corners?: Quad): BoardRead {
    if (Math.min(img.width, img.height) < SMALLEST_BOARD) {
        return toRead(nothing(middle(img)), false);
    }
    if (corners && !(sideOf(corners) >= SMALLEST_BOARD && isConvex(corners))) {
        return toRead(nothing(corners), false);
    }
    if (corners) return toRead(readTurned(model, img, snapped(img, corners)), true);
    for (const find of [findLarge, findSmall]) {
        const place = find(img);
        if (!place || place.fit < FITS) continue;
        const read = readTurned(model, img, place.quad);
        if (!legible(read)) continue;
        // A few evenly spaced lines of text can pass for a small board with a stray piece or none.
        if (find === findSmall && !isPosition(read)) continue;
        if (!isEmpty(read)) return toRead(read, true);
        // An empty board is decoration (or a lesson's blank): another on the page is meant.
        const other = findLarge(without(img, place.quad));
        if (other && other.fit >= FITS) {
            const second = readTurned(model, img, other.quad);
            if (legible(second) && !isEmpty(second)) return toRead(second, true);
        }
        return toRead(read, true);
    }
    return toRead(nothing(middle(img)), false);
}

// No board: every square empty and unsure, with a place for the user to start from.
function nothing(quad: Quad): Named & { quad: Quad } {
    const none = Array<number>(64).fill(0);
    return { labels: none, sure: none, mean: 0, quad };
}

// A square in the middle of the picture: a poor guess is harder to drag into place than none.
function middle(img: Gray): Quad {
    const half = Math.min(img.width, img.height) * 0.3;
    const x = img.width / 2;
    const y = img.height / 2;
    return [
        { x: x - half, y: y - half },
        { x: x + half, y: y - half },
        { x: x + half, y: y + half },
        { x: x - half, y: y + half },
    ];
}
