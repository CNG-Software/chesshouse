"use client";

// The whole picture with four handles to drag onto the board's corners, for when the board wasn't
// found or not quite. Each handle is a hollow ring, so the corner shows inside it; while a finger
// covers it, a magnifier above shows the spot. The arrow keys nudge a focused handle.
import { useEffect, useRef, useState } from "react";
import type { Point, Quad } from "@chesshouse/scan";
import { WholePicture } from "@/components/analysis/picture-canvas";
import { clockwise, cornersOf, movedTogether, withHandle } from "@/lib/corners";

const NAMES = ["Top left corner", "Top right corner", "Bottom right corner", "Bottom left corner"];
const LENS = 112; // the magnifier's side, in CSS pixels
const ZOOM = 2.5; // how much larger than on the page
const LENS_GAP = 36; // from the corner to the magnifier's near edge
const HEADER = 64; // the site's header, which would cover a magnifier drawn under it

type Drag =
    // One handle, held where it was touched so that it doesn't jump to the finger.
    | { handle: number; dx: number; dy: number; below: boolean }
    // The whole shape, from where the pointer and the handles were.
    | { handle: null; from: Point; points: Quad };

// `points` are the four handles, in no order: they move freely past each other, and lib/corners.ts
// says which corner each one is. A handle keeps its place in the list, so its focus stays with it.
export function CornerPicker({
    picture,
    points,
    onChange,
}: {
    picture: HTMLCanvasElement;
    points: Quad;
    onChange: (points: Quad) => void;
}) {
    const box = useRef<HTMLDivElement>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    const { width, height } = picture;
    const order = clockwise(points);
    const corners = cornersOf(points);

    // A pointer's place in the picture's own pixels.
    function pointAt(e: React.PointerEvent): Point {
        const r = box.current!.getBoundingClientRect();
        return {
            x: ((e.clientX - r.left) / r.width) * width,
            y: ((e.clientY - r.top) / r.height) * height,
        };
    }

    function grabHandle(e: React.PointerEvent<HTMLButtonElement>, handle: number) {
        if (e.button !== 0 || drag) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true }); // Safari doesn't, and the arrow keys need it
        const p = pointAt(e);
        const { x, y } = points[handle]!;
        const below = e.clientY - LENS_GAP - LENS < HEADER;
        setDrag({ handle, dx: x - p.x, dy: y - p.y, below });
    }

    function grabShape(e: React.PointerEvent<SVGPolygonElement>) {
        if (e.button !== 0 || drag) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ handle: null, from: pointAt(e), points });
    }

    // `handle` is what the event came from: a second finger elsewhere moves nothing.
    function onPointerMove(e: React.PointerEvent, handle: number | null) {
        if (!drag || drag.handle !== handle) return;
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const p = pointAt(e);
        if (drag.handle === null) {
            const by = { x: p.x - drag.from.x, y: p.y - drag.from.y };
            onChange(movedTogether(drag.points, by, picture));
        } else {
            const to = { x: p.x + drag.dx, y: p.y + drag.dy };
            onChange(withHandle(points, drag.handle, to, picture));
        }
    }

    const release = (handle: number | null) => setDrag((d) => (d?.handle === handle ? null : d));

    function onKeyDown(e: React.KeyboardEvent, handle: number) {
        const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
            e.key
        ];
        if (!way || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        // One pixel on the page, ten with Shift.
        const step = ((e.shiftKey ? 10 : 1) * width) / box.current!.clientWidth;
        const { x, y } = points[handle]!;
        const to = { x: x + way[0]! * step, y: y + way[1]! * step };
        onChange(withHandle(points, handle, to, picture));
    }

    const outline = corners.map((p) => `${p.x},${p.y}`).join(" ");
    const line = { fill: "none", vectorEffect: "non-scaling-stroke" } as const;

    return (
        <WholePicture ref={box} image={picture} label="Your picture">
            <svg
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio="none"
                aria-hidden
                className="pointer-events-none absolute inset-0 size-full touch-none overflow-visible"
            >
                {/* A light and a dark line together show on any picture. */}
                <polygon
                    points={outline}
                    strokeWidth={5}
                    style={{ ...line, stroke: "var(--background)" }}
                />
                <polygon
                    points={outline}
                    strokeWidth={2}
                    style={{ ...line, stroke: "var(--primary)" }}
                />
                {/* Dragging inside the shape moves all of it. */}
                <polygon
                    points={outline}
                    style={{ fill: "none", pointerEvents: "all" }}
                    className="cursor-move touch-none"
                    onPointerDown={grabShape}
                    onPointerMove={(e) => onPointerMove(e, null)}
                    onLostPointerCapture={() => release(null)}
                />
            </svg>
            {points.map((p, i) => (
                <button
                    key={i}
                    type="button"
                    aria-label={`${NAMES[order.indexOf(i)]}, move it with the arrow keys`}
                    className="group absolute grid size-12 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full outline-none active:cursor-grabbing"
                    style={{ left: `${(p.x / width) * 100}%`, top: `${(p.y / height) * 100}%` }}
                    onPointerDown={(e) => grabHandle(e, i)}
                    onPointerMove={(e) => onPointerMove(e, i)}
                    onLostPointerCapture={() => release(i)}
                    onKeyDown={(e) => onKeyDown(e, i)}
                >
                    <span className="size-7 rounded-full border-[3px] border-primary outline-2 outline-background group-focus-visible:outline-4 group-focus-visible:outline-foreground" />
                </button>
            ))}
            {drag && drag.handle !== null && (
                <Lens
                    picture={picture}
                    at={points[drag.handle]!}
                    corners={corners}
                    shown={box.current?.clientWidth ?? width}
                    below={drag.below}
                />
            )}
        </WholePicture>
    );
}

// The spot under the finger, enlarged, with the corner in the middle.
function Lens({
    picture,
    at,
    corners,
    shown,
    below,
}: {
    picture: HTMLCanvasElement;
    at: Point;
    corners: Quad;
    shown: number; // the picture's width on the page
    below: boolean;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    const scale = (shown / picture.width) * ZOOM; // picture pixels to the magnifier's
    const span = LENS / scale;

    useEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx || !picture.width) return;
        const sharp = Math.min(3, window.devicePixelRatio || 1);
        canvas.width = canvas.height = LENS * sharp;
        ctx.scale(sharp * scale, sharp * scale);
        ctx.translate(span / 2 - at.x, span / 2 - at.y);
        ctx.drawImage(picture, 0, 0);
    }, [picture, at, scale, span]);

    const left = (at.x / picture.width) * shown;
    const top = (at.y / picture.width) * shown;
    const inside = Math.min(Math.max(left, LENS / 2), Math.max(LENS / 2, shown - LENS / 2));

    return (
        <div
            aria-hidden
            className="pointer-events-none absolute z-10 overflow-hidden rounded-full border-2 border-foreground bg-muted"
            style={{
                width: LENS,
                height: LENS,
                left: inside - LENS / 2,
                top: below ? top + LENS_GAP : top - LENS_GAP - LENS,
            }}
        >
            <canvas ref={ref} className="absolute inset-0 size-full" />
            <svg
                viewBox={`${at.x - span / 2} ${at.y - span / 2} ${span} ${span}`}
                className="absolute inset-0 size-full"
            >
                <polygon
                    points={corners.map((p) => `${p.x},${p.y}`).join(" ")}
                    strokeWidth={2}
                    style={{
                        fill: "none",
                        stroke: "var(--primary)",
                        vectorEffect: "non-scaling-stroke",
                    }}
                />
            </svg>
        </div>
    );
}
