// Finds a printed board in a picture, tilted or seen at an angle, and flattens it.
//
// A chessboard is the one thing on a page whose 64 squares alternate light and dark. So `seeds`
// slides that pattern over a tiny copy of the picture, at every size and place and at a few
// tilts; `refine` then moves the four corners by ever smaller steps to where the pattern fits
// best and light meets dark most sharply. Pieces and hatching don't matter: squares are compared
// by their corners, where a piece seldom reaches, on a slightly blurred copy.
//
// Swift twin: apps/ios/Chesshouse/Scan/BoardFinder.swift (same steps, same constants).
import type { Gray, Point, Quad } from "./types";

// A copy no larger than `most` on its long side; each pixel is the average of what it covers.
export function shrink(img: Gray, most: number): Gray & { scale: number } {
    const scale = Math.min(1, most / Math.max(img.width, img.height));
    if (scale === 1) return { ...img, scale };
    const w = Math.max(8, Math.round(img.width * scale));
    const h = Math.max(8, Math.round(img.height * scale));
    // For each new pixel, the old ones it covers and by how much.
    const cover = (n: number, m: number) =>
        Array.from({ length: m }, (_, i) => {
            const from = (i * n) / m;
            const to = ((i + 1) * n) / m;
            const parts: { at: number; share: number }[] = [];
            for (let j = Math.floor(from); j < Math.min(n, Math.ceil(to)); j++) {
                const share = (Math.min(to, j + 1) - Math.max(from, j)) / (to - from);
                parts.push({ at: j, share });
            }
            return parts;
        });
    const cols = cover(img.width, w);
    const rows = cover(img.height, h);
    const narrow = new Float32Array(w * img.height);
    for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < w; x++) {
            let sum = 0;
            for (const p of cols[x]!) sum += img.data[y * img.width + p.at]! * p.share;
            narrow[y * w + x] = sum;
        }
    }
    const data = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let sum = 0;
            for (const p of rows[y]!) sum += narrow[p.at * w + x]! * p.share;
            data[y * w + x] = sum;
        }
    }
    return { data, width: w, height: h, scale };
}

// Box blur with clamped edges.
function blur(img: Gray, r: number): Gray {
    const { width: w, height: h, data } = img;
    const n = 2 * r + 1;
    const clamp = (v: number, most: number) => Math.min(most, Math.max(0, v));
    const across = new Float32Array(w * h);
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let sum = 0;
        for (let x = -r; x <= r; x++) sum += data[row + clamp(x, w - 1)]!;
        for (let x = 0; x < w; x++) {
            across[row + x] = sum / n;
            sum += data[row + clamp(x + r + 1, w - 1)]! - data[row + clamp(x - r, w - 1)]!;
        }
    }
    for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let y = -r; y <= r; y++) sum += across[clamp(y, h - 1) * w + x]!;
        for (let y = 0; y < h; y++) {
            out[y * w + x] = sum / n;
            sum += across[clamp(y + r + 1, h - 1) * w + x]! - across[clamp(y - r, h - 1) * w + x]!;
        }
    }
    return { data: out, width: w, height: h };
}

// The projective map from the unit square (0,0 = first corner, 1,0 = second) onto a quad.
type Projection = [number, number, number, number, number, number, number, number];

function projection([a, b, c, d]: Quad): Projection {
    const dx1 = b.x - c.x;
    const dx2 = d.x - c.x;
    const sx = a.x - b.x + c.x - d.x;
    const dy1 = b.y - c.y;
    const dy2 = d.y - c.y;
    const sy = a.y - b.y + c.y - d.y;
    const det = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / det;
    const h = (dx1 * sy - sx * dy1) / det;
    return [
        b.x - a.x + g * b.x,
        d.x - a.x + h * d.x,
        a.x,
        b.y - a.y + g * b.y,
        d.y - a.y + h * d.y,
        a.y,
        g,
        h,
    ];
}

// False for four points that aren't the corners of a convex shape in their order (a corner dragged
// across the board): no picture of a square looks like that.
export function isConvex(quad: Quad): boolean {
    const m = projection(quad);
    return m.every(Number.isFinite) && m[6] > -1 && m[7] > -1 && m[6] + m[7] > -1;
}

// The picture's brightness at a point of the unit square, between its four nearest pixels.
function sample(img: Gray, m: Projection, u: number, v: number): number {
    const w = m[6] * u + m[7] * v + 1;
    const x = (m[0] * u + m[1] * v + m[2]) / w - 0.5;
    const y = (m[3] * u + m[4] * v + m[5]) / w - 0.5;
    const cx = Math.min(img.width - 1.001, Math.max(0, x));
    const cy = Math.min(img.height - 1.001, Math.max(0, y));
    const i = Math.floor(cx);
    const j = Math.floor(cy);
    const fx = cx - i;
    const fy = cy - j;
    const p = j * img.width + i;
    const q = p + img.width;
    return (
        (img.data[p]! * (1 - fx) + img.data[p + 1]! * fx) * (1 - fy) +
        (img.data[q]! * (1 - fx) + img.data[q + 1]! * fx) * fy
    );
}

const IN = [0.15, 0.85]; // where a square's own colour shows, along each side
const CLEAR = 2.5; // the least difference in brightness that counts
const MOST = 25;

// How well the alternating pattern fits: the share of the 112 neighbouring pairs whose light
// square is the lighter (0..1), plus up to 0.25 for how clearly. Negative the other way round,
// which is a board turned a quarter.
export function patternFit(img: Gray, quad: Quad): number {
    const m = projection(quad);
    const tone = new Float32Array(64);
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            let sum = 0;
            for (const dv of IN)
                for (const du of IN) sum += sample(img, m, (c + du) / 8, (r + dv) / 8);
            tone[r * 8 + c] = sum / 4;
        }
    }
    return alternation(tone);
}

// Scores 64 squares' brightness as a chessboard whose first square is light (see patternFit).
function alternation(tone: Float32Array): number {
    let score = 0;
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const at = r * 8 + c;
            const sign = (r + c) % 2 === 0 ? 1 : -1;
            if (c < 7) score += pairScore(sign * (tone[at]! - tone[at + 1]!));
            if (r < 7) score += pairScore(sign * (tone[at]! - tone[at + 8]!));
        }
    }
    return score / 112;
}

// `d`: how much lighter the light square is.
function pairScore(d: number): number {
    const part = Math.max(-MOST, Math.min(MOST, d)) / 100;
    return d > CLEAR ? part + 1 : d < -CLEAR ? part - 1 : part;
}

const ALONG = [0.08, 0.16, 0.24, 0.76, 0.84, 0.92];
const BESIDE = 0.07;

// How sharply light turns to dark on the 14 inner lines, measured just beside each line near the
// squares' corners. This is what places the corners to within a fraction of a pixel.
function sharpness(img: Gray, quad: Quad): number {
    const m = projection(quad);
    let sum = 0;
    for (let i = 1; i < 8; i++) {
        const before = (i - BESIDE) / 8;
        const after = (i + BESIDE) / 8;
        for (let j = 0; j < 8; j++) {
            const sign = (i + j) % 2 ? 1 : -1;
            for (const a of ALONG) {
                const t = (j + a) / 8;
                sum += Math.min(60, sign * (sample(img, m, before, t) - sample(img, m, after, t)));
                sum += Math.min(60, sign * (sample(img, m, t, before) - sample(img, m, t, after)));
            }
        }
    }
    return sum / (7 * 8 * ALONG.length * 2);
}

const each = (q: Quad, f: (p: Point, i: number) => Point): Quad => [
    f(q[0], 0),
    f(q[1], 1),
    f(q[2], 2),
    f(q[3], 3),
];

// The side of a square with the quad's area.
export function sideOf(q: Quad): number {
    const cross = (q[2].x - q[0].x) * (q[3].y - q[1].y) - (q[3].x - q[1].x) * (q[2].y - q[0].y);
    return Math.sqrt(Math.abs(cross) / 2);
}

// The quad moved a step every way worth trying: as a whole, sized, stretched, turned, by one
// corner, and by one side.
function neighbours(q: Quad, step: number): Quad[] {
    const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
    const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    const r = (step / sideOf(q)) * 1.4;
    const ways = [
        { x: step, y: 0 },
        { x: -step, y: 0 },
        { x: 0, y: step },
        { x: 0, y: -step },
    ];
    const out: Quad[] = [];
    for (const w of ways) out.push(each(q, (p) => ({ x: p.x + w.x, y: p.y + w.y })));
    for (const k of [1 + r, 1 - r]) {
        out.push(each(q, (p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k })));
        out.push(each(q, (p) => ({ x: cx + (p.x - cx) * k, y: p.y })));
        out.push(each(q, (p) => ({ x: p.x, y: cy + (p.y - cy) * k })));
    }
    for (const a of [r, -r]) {
        out.push(each(q, (p) => ({ x: p.x - (p.y - cy) * a, y: p.y + (p.x - cx) * a })));
    }
    for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        for (const w of ways) {
            const moved = (p: Point) => ({ x: p.x + w.x, y: p.y + w.y });
            out.push(each(q, (p, j) => (j === i ? moved(p) : p)));
            out.push(each(q, (p, j) => (j === i || j === next ? moved(p) : p)));
        }
    }
    return out;
}

const TRIES = 12; // steps of one size, at most

function climb(quad: Quad, from: number, to: number, score: (q: Quad) => number): Quad {
    let best = quad;
    let top = score(quad);
    for (let step = from; step >= to; step /= 2) {
        for (let n = 0; n < TRIES; n++) {
            let next: Quad | null = null;
            for (const q of neighbours(best, step)) {
                const s = score(q);
                if (s > top) {
                    top = s;
                    next = q;
                }
            }
            if (!next) break;
            best = next;
        }
    }
    return best;
}

export const scaled = (q: Quad, k: number): Quad => each(q, (p) => ({ x: p.x * k, y: p.y * k }));

// The same place with the first corner moved on by `turns` quarter turns.
export function turned(q: Quad, turns: number): Quad {
    return each(q, (_, i) => q[((i + turns) % 4) as 0 | 1 | 2 | 3]);
}

const TILTS = [0, -3, 3, -6, 6, -9, 9]; // degrees
const SEED_SIZE = 96;
const SMALLEST = 0.3; // of the picture's short side

// The picture turned about its centre so that a board tilted by `cos`, `sin` stands straight.
function straightened(img: Gray, cos: number, sin: number): Gray {
    const { width, height } = img;
    const flat: Projection = [1, 0, 0, 0, 1, 0, 0, 0];
    const data = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const dx = x + 0.5 - width / 2;
            const dy = y + 0.5 - height / 2;
            const u = width / 2 + dx * cos - dy * sin;
            const v = height / 2 + dx * sin + dy * cos;
            data[y * width + x] = sample(img, flat, u, v);
        }
    }
    return { data, width, height };
}

// Where a board might be: the best place at each tilt, the likeliest first. A board turned a
// quarter comes back turned, so the pattern always fits the right way round (its fit is positive).
// patternFit on whole-pixel places of an upright square, its 256 sample points worked out once
// for each size.
export function seeds(img: Gray, tilts = TILTS): { quad: Quad; fit: number }[] {
    const tiny = shrink(img, SEED_SIZE);
    const soft = blur(tiny, 1);
    const { width, height } = soft;
    const short = Math.min(width, height);
    const out: { quad: Quad; fit: number }[] = [];
    const tone = new Float32Array(64);
    const points = Array.from({ length: 16 }, (_, i) => (i >> 1) + IN[i % 2]!);
    for (const tilt of tilts) {
        const cos = Math.cos((tilt * Math.PI) / 180);
        const sin = Math.sin((tilt * Math.PI) / 180);
        const { data } = tilt === 0 ? soft : straightened(soft, cos, sin);
        let top = 0;
        let place = { x: 0, y: 0, side: 0 };
        for (let side = short; side >= short * SMALLEST; side *= 0.93) {
            const step = Math.max(1, Math.round(side / 24));
            // How far each sample point lies from the corner: whole pixels, and the share of the next.
            const whole = points.map((p) => Math.floor(Math.max(0, (p * side) / 8 - 0.5)));
            const share = points.map((p, i) => Math.max(0, (p * side) / 8 - 0.5) - whole[i]!);
            for (let y = 0; y + side <= height + 0.01; y += step) {
                for (let x = 0; x + side <= width + 0.01; x += step) {
                    tone.fill(0);
                    for (let j = 0; j < 16; j++) {
                        const row = (y + whole[j]!) * width + x;
                        const fy = share[j]!;
                        for (let i = 0; i < 16; i++) {
                            const p = row + whole[i]!;
                            const fx = share[i]!;
                            const above = data[p]! * (1 - fx) + data[p + 1]! * fx;
                            const below = data[p + width]! * (1 - fx) + data[p + width + 1]! * fx;
                            tone[(j >> 1) * 8 + (i >> 1)]! += (above * (1 - fy) + below * fy) / 4;
                        }
                    }
                    const fit = alternation(tone);
                    if (Math.abs(fit) > Math.abs(top)) {
                        top = fit;
                        place = { x, y, side };
                    }
                }
            }
        }
        if (top === 0) continue;
        const corner = (x: number, y: number): Point => ({
            x: width / 2 + (x - width / 2) * cos - (y - height / 2) * sin,
            y: height / 2 + (x - width / 2) * sin + (y - height / 2) * cos,
        });
        const { x, y, side } = place;
        const quad: Quad = [
            corner(x, y),
            corner(x + side, y),
            corner(x + side, y + side),
            corner(x, y + side),
        ];
        const upright = top < 0 ? turned(quad, 1) : quad;
        out.push({ quad: scaled(upright, 1 / tiny.scale), fit: Math.abs(top) });
    }
    return out.sort((a, b) => b.fit - a.fit);
}

const REFINE_SIZE = 700;

// The corners moved onto the board, and how well the pattern fits there.
export function refine(img: Gray, quad: Quad): { quad: Quad; fit: number } {
    const g = shrink(img, REFINE_SIZE);
    const square = (sideOf(quad) * g.scale) / 8;
    const soft = blur(g, Math.max(1, Math.round(square / 9)));
    const fine = blur(g, Math.max(1, Math.round(square / 22)));
    let q = scaled(quad, g.scale);
    q = climb(q, square / 3, square / 24, (c) => patternFit(soft, c));
    q = climb(
        q,
        square / 8,
        square / 100,
        (c) => sharpness(fine, c) + 20 * Math.min(1, patternFit(soft, c)),
    );
    return { quad: scaled(q, 1 / g.scale), fit: patternFit(soft, q) };
}

// The same board one square over, each way. The pattern almost fits there too, the other way
// round, so a place is only trusted once these fit worse.
export function shifted(q: Quad): Quad[] {
    const at = projection(q);
    const point = (u: number, v: number): Point => {
        const w = at[6] * u + at[7] * v + 1;
        return {
            x: (at[0] * u + at[1] * v + at[2]) / w,
            y: (at[3] * u + at[4] * v + at[5]) / w,
        };
    };
    const e = 1 / 8;
    return [
        [e, 0],
        [-e, 0],
        [0, e],
        [0, -e],
    ].map(([u, v]) =>
        turned([point(u!, v!), point(1 + u!, v!), point(1 + u!, 1 + v!), point(u!, 1 + v!)], 1),
    );
}

// The board alone, seen straight on: size x size, each pixel the average of what it covers. The
// networks read it at BOARD; the check screen shows it larger.
export const BOARD = 256;

export function flatten(img: Gray, quad: Quad, size = BOARD): Float32Array {
    const m = projection(quad);
    const n = Math.max(1, Math.min(8, Math.ceil(sideOf(quad) / size)));
    const out = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let sum = 0;
            for (let j = 0; j < n; j++) {
                for (let i = 0; i < n; i++) {
                    sum += sample(img, m, (x + (i + 0.5) / n) / size, (y + (j + 0.5) / n) / size);
                }
            }
            out[y * size + x] = sum / (n * n);
        }
    }
    return out;
}
