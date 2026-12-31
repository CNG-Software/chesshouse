// What lib/scan.ts and its worker say to each other.
import type { BoardRead, Gray, Quad } from "@chesshouse/scan";

export const FLAT_SIZE = 512; // the straightened diagram's side, in pixels

export type Request = {
    id: number;
    model: string; // where the reader's weights are, as a whole URL (a worker has no page address)
    picture?: Gray; // with the first request only
    corners?: Quad;
};

// "unreadable": the file isn't a picture. "download": the reader isn't on this device yet and
// couldn't be fetched. "outdated": this page is from before a deploy that replaced the reader.
// "failed": anything else.
export type Fault = "unreadable" | "download" | "outdated" | "failed";

export type Answer =
    | { id: number; read: BoardRead; flat: Uint8ClampedArray<ArrayBuffer> | null }
    | { id: number; fault: Exclude<Fault, "unreadable"> };
