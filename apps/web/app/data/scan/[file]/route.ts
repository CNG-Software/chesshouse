// The diagram reader's weights (packages/scan/model/tiles.bin) as a static file at
// /data/scan/<MODEL_VERSION>.bin, fetched on the first scan. The version in the URL is the start
// of the file's hash, so a copy never goes stale: browsers keep it for a year, and the service
// worker keeps it for scanning offline (public/sw.js).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MODEL_VERSION } from "@chesshouse/scan";

export const dynamic = "force-static";
export const dynamicParams = false;

const FILE = `${MODEL_VERSION}.bin`;

export function generateStaticParams() {
    return [{ file: FILE }];
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
    if ((await params).file !== FILE) return new Response("Not found", { status: 404 });
    // `next build` and `next dev` both run in apps/web. The whole path is written out, so the
    // build traces this one file (a dynamic path would trace the project).
    const weights = await readFile(join(process.cwd(), "../../packages/scan/model/tiles.bin"));
    return new Response(new Uint8Array(weights), {
        headers: {
            "Content-Type": "application/octet-stream",
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    });
}
