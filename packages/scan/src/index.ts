// Reads a chess diagram from a picture, on the device. Browser and Node safe (no canvas, no
// fetch): the caller supplies the grey picture and the model file (@chesshouse/scan/model).
import type { Gray } from "./types";

export { parseModel, type Model } from "./net";
export { flatten } from "./quad";
export { readBoard } from "./read";
export { SURE, type BoardRead, type Gray, type Point, type Quad } from "./types";

// Names the model file in its URL and in the offline cache: the start of model/tiles.bin's
// SHA-256 (check-scan compares them).
export const MODEL_VERSION = "7715fcf7";

// Pictures are shrunk to this before reading: enough detail for a whole page, quick on a phone.
export const PICTURE_SIZE = 1600;

// Canvas pixels to grey (ITU-R 601).
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
    const data = new Float32Array(width * height);
    for (let i = 0; i < data.length; i++) {
        const p = i * 4;
        data[i] = 0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!;
    }
    return { data, width, height };
}
