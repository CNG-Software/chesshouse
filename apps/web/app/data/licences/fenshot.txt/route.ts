// The MIT notice of fenshot, whose networks the diagram reader runs (packages/scan/model): it has
// to come with every copy of the weights we hand out (data/scan). Linked from the credits.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-static";

export async function GET() {
    // The whole path is written out for the build's tracing, as in data/scan.
    const notice = await readFile(join(process.cwd(), "../../packages/scan/model/LICENSE"), "utf8");
    return new Response(notice, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
