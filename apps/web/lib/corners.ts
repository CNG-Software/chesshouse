// The four corner handles laid over a picture (components/analysis/corner-picker.tsx). They move
// freely, past each other too, so which handle is which corner is worked out from where they are.
// Pure, in the picture's own pixels.
import type { Point, Quad } from "@chesshouse/scan";

const LEAST_SIDE = 32; // closer corners show no squares

// The handles' numbers clockwise around their middle, from the top left one.
export function clockwise(points: Quad): number[] {
    const cx = points.reduce((sum, p) => sum + p.x, 0) / 4;
    const cy = points.reduce((sum, p) => sum + p.y, 0) / 4;
    const angle = (i: number) => Math.atan2(points[i]!.y - cy, points[i]!.x - cx);
    const round = [0, 1, 2, 3].sort((a, b) => angle(a) - angle(b));
    // Nearest the top left along the diagonal, which holds wherever on the page the board is.
    const near = round.map((i) => points[i]!.x + points[i]!.y);
    const first = near.indexOf(Math.min(...near));
    return [...round.slice(first), ...round.slice(0, first)];
}

// The corners for the reader: top left, top right, bottom right, bottom left.
export const cornersOf = (points: Quad): Quad => clockwise(points).map((i) => points[i]!) as Quad;

// Whether they can be a board's: four sides of a sensible length, bending outwards at each corner.
export function isBoardShaped(points: Quad): boolean {
    const q = cornersOf(points);
    return q.every((a, i) => {
        const b = q[(i + 1) % 4]!;
        const c = q[(i + 2) % 4]!;
        const side = Math.hypot(b.x - a.x, b.y - a.y);
        const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        return side >= LEAST_SIDE && turn / side >= LEAST_SIDE / 2; // c's distance from the side
    });
}

type Size = { width: number; height: number };
const within = (v: number, least: number, most: number) => Math.min(most, Math.max(least, v));

export const keptInside = (points: Quad, { width, height }: Size): Quad =>
    points.map((p) => ({ x: within(p.x, 0, width), y: within(p.y, 0, height) })) as Quad;

// One handle put somewhere, or as near as the picture goes.
export const withHandle = (points: Quad, handle: number, to: Point, size: Size): Quad =>
    keptInside(points.map((p, i) => (i === handle ? to : p)) as Quad, size);

// All four moved together, keeping their shape at the picture's edges.
export function movedTogether(points: Quad, by: Point, { width, height }: Size): Quad {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const dx = within(by.x, -Math.min(...xs), width - Math.max(...xs));
    const dy = within(by.y, -Math.min(...ys), height - Math.max(...ys));
    return points.map((p) => ({ x: p.x + dx, y: p.y + dy })) as Quad;
}
