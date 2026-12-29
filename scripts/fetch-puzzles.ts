// Chooses the opening puzzles (manual, needs network; not part of `pnpm check`). Streams the
// Lichess puzzle database (CC0, about 310 MB), keeps well-tested puzzles from the openings we
// teach with the learner's side to play, picks PUZZLES_PER_LEVEL of each level for every opening,
// and writes packages/openings/data/puzzles/puzzles.tsv and its README. The content build then
// checks every move (src/build-puzzles.ts). See docs/decisions/content.md.
//
//   pnpm puzzles            downloads (about 10 minutes), then chooses
//   pnpm puzzles --cached   chooses again from the last download's candidates (.cache)
//
// Learners' progress is stored by puzzle id, so a puzzle already in puzzles.tsv is kept as long
// as it still builds; a run only fills the gaps.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { buildAll } from "../packages/openings/src/build";
import {
    buildPuzzle,
    levelOf,
    parsePuzzleRows,
    PUZZLE_COLUMNS,
    puzzlePosition,
    type PuzzleRow,
} from "../packages/openings/src/build-puzzles";
import {
    PUZZLE_LEVELS,
    PUZZLES_PER_LEVEL,
    type Opening,
    type Puzzle,
    type PuzzleLevel,
} from "../packages/openings/src/types";

const ROOT = join(import.meta.dirname, "..");
const DATA = join(ROOT, "packages/openings/data/puzzles");
const CACHE = join(ROOT, ".cache/puzzle-candidates.json");
const URL_ = "https://database.lichess.org/lichess_db_puzzle.csv.zst";

type Candidate = {
    id: string;
    slug: string;
    rating: number;
    deviation: number;
    popularity: number;
    plays: number;
    start: number; // the move number the puzzle starts at
    fen: string;
    moves: string;
    themes: string;
    gameUrl: string;
};

// A puzzle must pass the first filter; an opening short of puzzles tries the next ones in order.
type Filter = { plays: number; popularity: number; start: number; deviation: number };
const FILTERS: Filter[] = [
    { plays: 500, popularity: 90, start: 15, deviation: 100 },
    { plays: 100, popularity: 90, start: 15, deviation: 100 },
    { plays: 100, popularity: 80, start: 15, deviation: 100 },
    { plays: 100, popularity: 80, start: 18, deviation: 100 },
    { plays: 100, popularity: 80, start: 18, deviation: 150 },
];
const WIDEST = FILTERS[FILTERS.length - 1]!;
const RATING = { min: 600, max: 2000 };
const MAX_LEARNER_MOVES = 4;

const passes = (c: Candidate, f: Filter) =>
    c.plays >= f.plays &&
    c.popularity >= f.popularity &&
    c.start <= f.start &&
    c.deviation <= f.deviation;

// --- Openings: [Family] names as Lichess writes them in OpeningTags -----------------------------

const tagOf = (name: string) =>
    name
        .normalize("NFD")
        .replace(/[\u0300-\u036f'’:,.]/g, "")
        .trim()
        .replace(/\s+/g, "_");

const { openings, errors: lessonErrors } = buildAll(undefined, null);
if (lessonErrors.length > 0) throw new Error(`the lessons don't build: ${lessonErrors[0]}`);
const families = openings.flatMap((o) => {
    const pgn = readFileSync(join(ROOT, `packages/openings/content/${o.slug}.pgn`), "utf8");
    const family = /^\[Family "([^"]+)"\]/m.exec(pgn.split(/\n\n/)[0]!)![1]!;
    return family.split("|").map((f) => ({ slug: o.slug, side: o.side, tag: tagOf(f) }));
});

// The most specific (longest) matching family among the openings of that side.
function openingOf(tags: string[], side: string): string | null {
    let best: (typeof families)[number] | null = null;
    for (const f of families) {
        if (f.side !== side || (best && best.tag.length >= f.tag.length)) continue;
        if (tags.some((t) => t === f.tag || t.startsWith(`${f.tag}_`))) best = f;
    }
    return best?.slug ?? null;
}

const HEADER =
    "PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags";

function parseRow(row: string): Candidate | null {
    const [id, fen, moves, rating, deviation, popularity, plays, themes, gameUrl, tags] =
        row.split(",");
    if (!tags || !id || !fen || !moves || !themes || !gameUrl) return null;
    const fields = fen.split(" ");
    const plies = moves.split(" ").length;
    const c = {
        id,
        rating: Number(rating),
        deviation: Number(deviation),
        popularity: Number(popularity),
        plays: Number(plays),
        start: Number(fields[5]),
        fen,
        moves,
        themes,
        gameUrl,
    };
    if (c.rating < RATING.min || c.rating > RATING.max) return null;
    if (plies % 2 !== 0 || plies > 2 * MAX_LEARNER_MOVES) return null;
    // The FEN is before the opponent's move, so the learner is the other side.
    const slug = openingOf(tags.split(" "), fields[1] === "w" ? "black" : "white");
    if (!slug) return null;
    const candidate = { ...c, slug };
    return passes(candidate, WIDEST) ? candidate : null;
}

// --- Download -----------------------------------------------------------------------------------

// The archive is a pzstd chain: a 12-byte skippable frame holding the next frame's compressed
// length, then that zstd frame, and so on. Node's stream decompressor stops after the first
// skippable frame, so the frames are cut out and decompressed one by one.
const SKIPPABLE = 0x184d2a50;

async function* download(info: { modified: string }): AsyncGenerator<Buffer> {
    let received = 0;
    let total = 0;
    let etag = "";
    let nextReport = 0;
    // Any number of cuts is fine as long as each try gets further.
    for (let stuck = 0; ;) {
        const before = received;
        try {
            const headers: Record<string, string> = { "User-Agent": "chesshouse-dev" };
            if (received > 0) Object.assign(headers, { Range: `bytes=${received}-` });
            if (received > 0) headers["If-Range"] = etag;
            const res = await fetch(URL_, { headers });
            if (res.status !== (received > 0 ? 206 : 200) || !res.body) {
                throw new Error(`unexpected answer ${res.status}`);
            }
            if (received === 0) {
                total = Number(res.headers.get("content-length"));
                etag = res.headers.get("etag") ?? "";
                info.modified = res.headers.get("last-modified") ?? "";
                if (!total || !etag || !info.modified) throw new Error("incomplete headers");
            }
            for await (const chunk of res.body) {
                received += chunk.length;
                if (received >= nextReport) {
                    console.log(`  ${Math.round((100 * received) / total)}% downloaded`);
                    nextReport += total / 20;
                }
                yield Buffer.from(chunk);
            }
            if (received === total) return;
            throw new Error(`the connection closed at ${received} of ${total} bytes`);
        } catch (e) {
            stuck = received > before ? 0 : stuck + 1;
            if (stuck >= 5 || received > total) throw e;
            console.log(`  ${(e as Error).message}; carrying on from there`);
            await new Promise((r) => setTimeout(r, 5000));
        }
    }
}

async function* rows(info: { modified: string }): AsyncGenerator<string> {
    let chunks: Buffer[] = [];
    let size = 0;
    let need = 12; // bytes to have before the next block can be read
    let tail = Buffer.alloc(0); // a row cut in two by a frame boundary
    for await (const chunk of download(info)) {
        chunks.push(chunk);
        size += chunk.length;
        if (size < need) continue;
        let buf = Buffer.concat(chunks);
        while (buf.length >= 12) {
            if (buf.readUInt32LE(0) !== SKIPPABLE || buf.readUInt32LE(4) !== 4) {
                throw new Error("not a pzstd archive: a block doesn't start as expected");
            }
            need = 12 + buf.readUInt32LE(8);
            if (buf.length < need) break;
            const text = Buffer.concat([tail, zstdDecompressSync(buf.subarray(12, need))]);
            const end = text.lastIndexOf(10) + 1;
            for (const row of text.toString("utf8", 0, end).split("\n")) if (row) yield row;
            tail = text.subarray(end);
            buf = buf.subarray(need);
            need = 12;
        }
        chunks = [buf];
        size = buf.length;
    }
    if (size > 0) throw new Error("the archive ends in the middle of a block");
    if (tail.length > 0) yield tail.toString("utf8");
}

type Cache = { modified: string; total: number; candidates: Candidate[] };

async function fetchCandidates(): Promise<Cache> {
    console.log(`reading ${URL_}`);
    const info = { modified: "" };
    const candidates: Candidate[] = [];
    let total = 0;
    for await (const row of rows(info)) {
        if (total === 0 && !row.startsWith("PuzzleId,")) throw new Error("no header row");
        if (row.startsWith("PuzzleId,")) {
            if (!row.startsWith(HEADER)) throw new Error(`the columns changed: ${row}`);
        } else {
            const c = parseRow(row);
            if (c) candidates.push(c);
        }
        total++;
    }
    const cache = { modified: info.modified, total: total - 1, candidates };
    mkdirSync(join(ROOT, ".cache"), { recursive: true });
    writeFileSync(`${CACHE}.part`, JSON.stringify(cache));
    renameSync(`${CACHE}.part`, CACHE);
    return cache;
}

const cached = process.argv.includes("--cached");
if (cached && !existsSync(CACHE)) throw new Error("no candidates saved yet: run pnpm puzzles");
const { modified, total, candidates } = cached
    ? (JSON.parse(readFileSync(CACHE, "utf8")) as Cache)
    : await fetchCandidates();
console.log(`${total} puzzles read (file of ${modified}), ${candidates.length} candidates`);

// --- Choice -------------------------------------------------------------------------------------

const MAX_MATES_IN_ONE = Math.floor(PUZZLES_PER_LEVEL / 3);
const MAX_SAME_IDEA = 3; // of one idea in a level
const SAME_IDEA_COST = 4; // a repeated idea weighs as much as starting this many moves later
const POOL = 60; // the earliest candidates of a rating band that are looked at closely

const LEVEL_RATINGS: Record<PuzzleLevel, [number, number]> = {
    easy: [RATING.min, 1200],
    medium: [1200, 1600],
    hard: [1600, RATING.max + 1],
};

type Chosen = { row: PuzzleRow; puzzle: Puzzle; theme: string };

const count = <T>(list: T[], test: (x: T) => boolean) => list.filter(test).length;
const learnerMoves = (moves: string) =>
    moves
        .split(" ")
        .filter((_, i) => i % 2 === 1)
        .join(" ");
const isMateInOne = (p: Puzzle) => p.steps.length === 2 && p.steps[1]!.san.endsWith("#");

const byOpening = new Map<string, Candidate[]>(openings.map((o) => [o.slug, []]));
for (const c of candidates) byOpening.get(c.slug)?.push(c);

const positions = new Set<string>();
const kept = new Map<string, Chosen[]>(openings.map((o) => [o.slug, []]));
const file = join(DATA, "puzzles.tsv");
if (existsSync(file)) {
    const errors: string[] = [];
    let dropped = 0;
    const ids = new Set<string>();
    for (const row of parsePuzzleRows(readFileSync(file, "utf8"), errors)) {
        const opening = openings.find((o) => o.slug === row.slug);
        const built = opening ? buildPuzzle(row, opening.side) : { error: "unknown opening" };
        const list = kept.get(row.slug) ?? [];
        const problem =
            "error" in built
                ? built.error
                : ids.has(row.id) || positions.has(puzzlePosition(built.puzzle))
                  ? "a duplicate"
                  : count(list, (c) => c.row.level === row.level) >= PUZZLES_PER_LEVEL
                    ? "more than its level needs"
                    : null;
        if (problem || "error" in built) {
            console.log(`  dropped ${row.id} (${row.slug}): ${problem}`);
            dropped++;
            continue;
        }
        ids.add(row.id);
        positions.add(puzzlePosition(built.puzzle));
        list.push({ row, ...built });
    }
    if (errors.length > 0) throw new Error(errors.join("\n"));
    console.log(`kept ${ids.size} puzzles of the last run, dropped ${dropped}`);
}

function fillLevel(opening: Opening, level: PuzzleLevel, chosen: Chosen[]): string | null {
    const all = byOpening.get(opening.slug)!.filter((c) => levelOf(c.rating) === level);
    const [low, high] = LEVEL_RATINGS[level];
    const width = (high - low) / PUZZLES_PER_LEVEL;
    const bandOf = (rating: number) => Math.floor((rating - low) / width);
    const inLevel = () => chosen.filter((c) => c.row.level === level);

    const pick = (pool: Candidate[], strict: boolean): boolean => {
        const sorted = pool
            .filter((c) => !chosen.some((o) => o.row.id === c.id))
            .sort(
                (a, b) =>
                    a.start - b.start ||
                    b.popularity - a.popularity ||
                    b.plays - a.plays ||
                    (a.id < b.id ? -1 : 1),
            );
        const taken = new Set(chosen.map((c) => learnerMoves(c.row.moves)));
        const seen = new Set<string>();
        let best: { cost: number; chosen: Chosen } | null = null;
        let looked = 0;
        for (const c of sorted) {
            if (looked >= POOL) break;
            const solution = learnerMoves(c.moves);
            // The same solution in the same opening is the same trap again.
            if (strict && (taken.has(solution) || seen.has(solution))) continue;
            seen.add(solution);
            const row: PuzzleRow = {
                id: c.id,
                slug: opening.slug,
                level,
                rating: c.rating,
                fen: c.fen,
                moves: c.moves,
                themes: c.themes,
                // The file writes /game/<id>; /<id> is the address Lichess itself links to.
                gameUrl: c.gameUrl.replace("lichess.org/game/", "lichess.org/"),
            };
            const built = buildPuzzle(row, opening.side);
            if ("error" in built || positions.has(puzzlePosition(built.puzzle))) continue;
            looked++;
            const mates = count(inLevel(), (o) => isMateInOne(o.puzzle));
            if (isMateInOne(built.puzzle) && mates >= MAX_MATES_IN_ONE) continue;
            const sameIdea = (o: Chosen) => o.puzzle.idea === built.puzzle.idea;
            if (strict && count(inLevel(), sameIdea) >= MAX_SAME_IDEA) continue;
            const cost = c.start + SAME_IDEA_COST * count(chosen, sameIdea);
            if (!best || cost < best.cost) best = { cost, chosen: { row, ...built } };
        }
        if (!best) return false;
        chosen.push(best.chosen);
        positions.add(puzzlePosition(best.chosen.puzzle));
        return true;
    };

    // One from every rating band first, then from anywhere in the level.
    for (const [i, filter] of FILTERS.entries()) {
        const pool = all.filter((c) => passes(c, filter));
        for (let band = 0; band < PUZZLES_PER_LEVEL; band++) {
            if (inLevel().length >= PUZZLES_PER_LEVEL) break;
            if (inLevel().some((c) => bandOf(c.row.rating) === band)) continue;
            pick(
                pool.filter((c) => bandOf(c.rating) === band),
                true,
            );
        }
        while (inLevel().length < PUZZLES_PER_LEVEL && pick(pool, true));
        if (inLevel().length >= PUZZLES_PER_LEVEL) {
            return i === 0 ? null : `filter ${i + 1} of ${FILTERS.length}`;
        }
    }
    while (inLevel().length < PUZZLES_PER_LEVEL && pick(all, false));
    return inLevel().length >= PUZZLES_PER_LEVEL
        ? "widest filter, repeating ideas"
        : `ONLY ${inLevel().length} PUZZLES`;
}

const relaxed: string[] = [];
const ideas = new Map<string, number>();
const lines: string[] = [];
for (const o of [...openings].sort((a, b) => (a.slug < b.slug ? -1 : 1))) {
    const chosen = kept.get(o.slug)!;
    for (const level of PUZZLE_LEVELS) {
        const note = fillLevel(o, level, chosen);
        if (note) relaxed.push(`${o.slug}, ${level}: ${note}`);
    }
    chosen.sort((a, b) => a.row.rating - b.row.rating || (a.row.id < b.row.id ? -1 : 1));
    for (const c of chosen) {
        ideas.set(c.theme, (ideas.get(c.theme) ?? 0) + 1);
        lines.push(PUZZLE_COLUMNS.map((k) => c.row[k as keyof PuzzleRow]).join("\t"));
    }
}

mkdirSync(DATA, { recursive: true });
writeFileSync(file, `${PUZZLE_COLUMNS.join("\t")}\n${lines.join("\n")}\n`);
const first = FILTERS[0]!;
writeFileSync(
    join(DATA, "README.md"),
    `# Opening puzzles

\`puzzles.tsv\` is chosen by \`pnpm puzzles\` (\`scripts/fetch-puzzles.ts\`) from the Lichess puzzle
database. Don't edit it by hand.

- **Source:** <${URL_}>, the file of ${modified} (${total} puzzles).
- **Licence:** CC0 1.0, public domain (<https://database.lichess.org/#puzzles>). The sentences that
  name each puzzle's idea are our own (\`src/puzzle-themes.ts\`).
- **Filter:** rating ${RATING.min}-${RATING.max}, rating deviation at most ${first.deviation}, popularity at least ${first.popularity}, at least
  ${first.plays} plays, starting by move ${first.start}, 1 to ${MAX_LEARNER_MOVES} learner moves, the learner's side to play. An opening
  that is short of puzzles relaxes this step by step (\`FILTERS\` in the script).
- **Levels:** easy below 1200, medium below 1600, hard to ${RATING.max}; ${PUZZLES_PER_LEVEL} of each for every opening.
- **Columns:** \`fen\` is the position before the opponent's move, and \`moves\` starts with that move.
  \`themes\` are Lichess's own names.
- **Ids are kept.** Learners' progress is stored by puzzle id, so a later run keeps every puzzle
  that still builds and only fills gaps.
`,
);
console.log(`\n${lines.length} puzzles written`);
console.log(relaxed.length ? `relaxed:\n  ${relaxed.join("\n  ")}` : "no opening was relaxed");
console.log("by theme:");
for (const [theme, n] of [...ideas].sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${theme}`);
