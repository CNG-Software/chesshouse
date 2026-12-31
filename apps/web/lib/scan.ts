// THE module that reads pictures of chess diagrams. Everything happens on the device: the picture
// is decoded here, read in a web worker (scan.worker.ts, packages/scan) and kept in memory only
// until close(). It is never sent, stored or logged; the one request is for the reader's weights.
import { MODEL_VERSION, PICTURE_SIZE, toGray, type BoardRead, type Quad } from "@chesshouse/scan";
import { FLAT_SIZE, type Answer, type Fault, type Request } from "./scan-messages";

export type { Fault } from "./scan-messages";

export class ScanError extends Error {
    constructor(readonly fault: Fault) {
        super(fault);
    }
}

export const FAULT_TEXT: Record<Fault, string> = {
    unreadable: "This file can't be opened as a picture. Try a JPEG or PNG.",
    download: "The diagram reader needs to download once. Connect to the internet and try again.",
    outdated: "Chesshouse has been updated since you opened this page. Reload it and try again.",
    failed: "The diagram reader stopped before it was done. Try again, or set the position up by hand.",
};

export type Reading = {
    read: BoardRead; // its corners are in the pixels of picture()'s canvas
    flat: ImageData | null; // the board straightened, the way up it was printed; null if not found
};

export type Scan = {
    // The picture, upright and at most PICTURE_SIZE on its long side, to draw on the page.
    picture: () => Promise<HTMLCanvasElement>;
    // Reads the diagram, at the given corners or wherever it is. Null when a newer read() or
    // close() came first. Both reject with a ScanError; read() can then be tried again.
    read: (corners?: Quad) => Promise<Reading | null>;
    close: () => void;
};

export function openScan(file: File): Scan {
    const decoded = decode(file);
    let worker: Worker | null = null;
    let waiting: { resolve: (r: Reading | null) => void; reject: (e: ScanError) => void } | null =
        null;
    let latest = 0;
    let closed = false;

    function stop() {
        worker?.terminate();
        worker = null;
    }

    function settle(result: Reading | null | ScanError) {
        const w = waiting;
        waiting = null;
        if (result instanceof ScanError) w?.reject(result);
        else w?.resolve(result);
    }

    function start(): Worker {
        const w = new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
        w.onmessage = ({ data }: MessageEvent<Answer>) => {
            if (data.id !== latest) return;
            if ("fault" in data) return settle(new ScanError(data.fault));
            const flat = data.flat && new ImageData(data.flat, FLAT_SIZE, FLAT_SIZE);
            settle({ read: data.read, flat });
        };
        // The worker answers its own errors, so this is its script failing to load: offline, and
        // never used before. The next read starts a new one.
        w.onerror = () => {
            stop();
            settle(new ScanError("download"));
        };
        return w;
    }

    async function read(corners?: Quad): Promise<Reading | null> {
        if (closed) return null;
        const id = ++latest;
        settle(null);
        const canvas = await decoded.catch((e: unknown) => {
            if (id === latest) throw e;
        });
        if (!canvas || id !== latest) return null;
        return new Promise((resolve, reject) => {
            waiting = { resolve, reject };
            const model = new URL(`/data/scan/${MODEL_VERSION}.bin`, location.origin).href;
            const request: Request = { id, model, corners };
            try {
                if (worker) return worker.postMessage(request);
                const picture = grayOf(canvas);
                worker = start();
                worker.postMessage({ ...request, picture }, [picture.data.buffer]);
            } catch {
                stop();
                settle(new ScanError("failed"));
            }
        });
    }

    return {
        picture: () => decoded,
        read,
        close() {
            closed = true;
            latest++;
            settle(null);
            stop();
            // Frees the pixels now instead of whenever the canvas is collected (iPhones allow a
            // page only so much canvas memory).
            decoded.then(
                (canvas) => (canvas.width = canvas.height = 0),
                () => {},
            );
        },
    };
}

const SMALLEST = 32; // pixels a side: less can't show 64 squares

async function decode(file: File): Promise<HTMLCanvasElement> {
    try {
        const { image, width, height, done } = await imageOf(file);
        try {
            const scale = Math.min(1, PICTURE_SIZE / Math.max(width, height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(width * scale);
            canvas.height = Math.round(height * scale);
            if (Math.min(canvas.width, canvas.height) < SMALLEST) throw new Error("too small");
            const ctx = canvas.getContext("2d")!;
            // Paper under a picture with a see-through background, which would read as black.
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            return canvas;
        } finally {
            done();
        }
    } catch {
        throw new ScanError("unreadable");
    }
}

type Decoded = { image: CanvasImageSource; width: number; height: number; done: () => void };

// Both ways turn a photo upright by its EXIF orientation. createImageBitmap decodes off the main
// thread; a browser that doesn't know "from-image" refuses it, and an <img> opens a few kinds of
// file it can't (SVG, and HEIC in Safari).
async function imageOf(file: File): Promise<Decoded> {
    try {
        const image = await createImageBitmap(file, { imageOrientation: "from-image" });
        return { image, width: image.width, height: image.height, done: () => image.close() };
    } catch {
        const url = URL.createObjectURL(file);
        const done = () => URL.revokeObjectURL(url);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            return { image, width: image.naturalWidth, height: image.naturalHeight, done };
        } catch (e) {
            done();
            throw e;
        }
    }
}

function grayOf(canvas: HTMLCanvasElement) {
    const { width, height } = canvas;
    return toGray(canvas.getContext("2d")!.getImageData(0, 0, width, height).data, width, height);
}
