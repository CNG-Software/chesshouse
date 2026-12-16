// Gate for appearance, boards and piece sets (docs/decisions/design-system-ui.md). It reads
// apps/web/app/globals.css and apps/web/app/pieces.css against apps/web/lib/theme-config.ts:
//   - modes: Dark is the site :root block, Light is [data-theme="light"] on top of it; no other
//     [data-theme] block exists and site blocks set no board variable
//   - text contrast in both modes (WCAG AA, 4.5:1): foreground, muted text and the accent on the
//     page and on cards, and text on the accent (buttons)
//   - MODE_BACKGROUND (the <meta name="theme-color"> hex) is close to each mode's --background
//   - boards: one block per BOARDS id (the default as ":root, [data-board=<id>]", first), each
//     defining every BOARD_VARS entry; the squares read (>= 1.8:1) and the highlight is visibly
//     different from both squares
//   - piece sets: one block per PIECE_SETS id (the default with :root), all 12 --piece-<key> as
//     url("/pieces/<id>/<key>.svg"), every file and the set's LICENSE present in apps/web/public
//   - the boot script knows every board and piece-set id
//   - no CSS gradients anywhere in apps/web (the design is flat colour; owner's rule)
// It then breaks copies of the CSS (and fakes missing files) on purpose and confirms each
// breakage is caught.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
    BOARDS,
    BOARD_VARS,
    DEFAULT_BOARD,
    DEFAULT_PIECES,
    MODES,
    MODE_BACKGROUND,
    PIECE_KEYS,
    PIECE_SETS,
    type ResolvedMode,
} from "../apps/web/lib/theme-config";

type Rgb = [number, number, number];
type Vars = Map<string, string>;
type Rule = { selectors: string[]; vars: Vars };

const WEB = join(import.meta.dirname, "../apps/web");
const CSS_PATH = join(WEB, "app/globals.css");
const PIECES_PATH = join(WEB, "app/pieces.css");
const PUBLIC = join(WEB, "public");

// Every innermost `selectors { declarations }` rule, in source order, comments stripped.
// Nested at-rules (@theme, @keyframes, @layer) yield their inner rules, which never match the
// selectors this gate looks for.
function rules(css: string): Rule[] {
    const out: Rule[] = [];
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = m[1]!
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        const vars: Vars = new Map();
        for (const d of m[2]!.matchAll(/(--[A-Za-z0-9-]+)\s*:\s*([^;]+);/g))
            vars.set(d[1]!, d[2]!.trim());
        out.push({ selectors, vars });
    }
    return out;
}

// The ids in a rule's [data-<attr>="<id>"] selectors.
const attrIds = (rule: Rule, attr: string) =>
    rule.selectors.flatMap((s) => {
        const m = new RegExp(`^\\[data-${attr}="([^"]*)"\\]$`).exec(s);
        return m ? [m[1]!] : [];
    });

function resolve(name: string, vars: Vars, depth = 0): string {
    const v = vars.get(name);
    if (v === undefined) throw new Error(`${name} is not defined`);
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(v);
    if (ref && depth < 10) return resolve(ref[1]!, vars, depth + 1);
    return v;
}

// oklch(L C H [/ A]) -> OKLab, then linear sRGB (clamped).
function oklab(value: string): Rgb {
    const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(value);
    if (!m) throw new Error(`not an oklch colour: ${value}`);
    const [L, C, H] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
}
function oklchToLinear(value: string): Rgb {
    const [L, a, b] = oklab(value);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    return [
        clamp(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s),
        clamp(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s),
        clamp(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s),
    ];
}
const isOpaque = (value: string) => /^oklch\([^/]*\)$/.test(value);

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function contrast(x: Rgb, y: Rgb): number {
    const [a, b] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
    return (a + 0.05) / (b + 0.05);
}
const toSrgb8 = (c: Rgb) =>
    c.map((x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
const fromHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// --- Modes (site colours) -----------------------------------------------------------------------

export function checkModes(css: string): string[] {
    const errors: string[] = [];
    const all = rules(css);
    const boardVars = new Set<string>(BOARD_VARS);

    // Site rules: the plain :root block(s) and every [data-theme] block.
    const siteRoot = all.filter((r) => r.selectors.length === 1 && r.selectors[0] === ":root");
    if (siteRoot.length === 0) return ["globals.css has no site :root block"];
    const themed = all.filter((r) => attrIds(r, "theme").length > 0);
    for (const r of [...siteRoot, ...themed]) {
        for (const name of r.vars.keys()) {
            if (boardVars.has(name)) {
                errors.push(`site block "${r.selectors.join(", ")}" sets board variable ${name}`);
            }
        }
    }

    const modeIds = MODES.map((m) => m.id as string);
    if (!modeIds.includes("light") || !modeIds.includes("dark")) {
        errors.push("MODES must include light and dark");
    }
    for (const r of themed) {
        for (const id of attrIds(r, "theme")) {
            if (id !== "light") errors.push(`[data-theme="${id}"] is not a mode with a CSS block`);
        }
    }

    const root: Vars = new Map(siteRoot.flatMap((r) => [...r.vars]));
    const light = themed.filter((r) => attrIds(r, "theme").includes("light"));
    const modes: [ResolvedMode, Vars | null][] = [
        ["dark", root],
        ["light", light.length ? new Map([...root, ...light.flatMap((r) => [...r.vars])]) : null],
    ];
    for (const [mode, vars] of modes) {
        if (!vars) {
            errors.push(`${mode}: no [data-theme="${mode}"] block in globals.css`);
            continue;
        }
        const color = (name: string) => oklchToLinear(resolve(name, vars));
        try {
            const pairs: [string, string][] = [
                ["--foreground", "--background"],
                ["--foreground", "--card"],
                ["--muted-foreground", "--background"],
                ["--muted-foreground", "--card"],
                ["--primary", "--background"],
                ["--primary", "--card"],
                ["--primary-foreground", "--primary"],
            ];
            for (const [fg, bg] of pairs) {
                const r = contrast(color(fg), color(bg));
                if (r < 4.5) {
                    errors.push(`${mode}: ${fg} on ${bg} is ${r.toFixed(2)}:1 (needs 4.5:1)`);
                }
            }
            const want = toSrgb8(color("--background"));
            const got = fromHex(MODE_BACKGROUND[mode]);
            const dist = Math.hypot(...want.map((w, i) => w - got[i]!));
            if (dist > 30) {
                const hex = `#${want.map((x) => x.toString(16).padStart(2, "0")).join("")}`;
                errors.push(
                    `${mode}: MODE_BACKGROUND ${MODE_BACKGROUND[mode]} drifted from --background (${hex})`,
                );
            }
        } catch (e) {
            errors.push(`${mode}: ${(e as Error).message}`);
        }
    }
    return errors;
}

// --- Boards ---------------------------------------------------------------------------------------

// The board paints the highlight as a tint over the square (color-mix in board.tsx): 40% for
// the last move's destination, 28% for its origin. The check measures the 40% tint, blended in
// OKLab (an approximation of the browser's compositing), against the bare square. 0.045 is a
// difference a viewer still sees at a glance; two squares of one board are ~0.35 apart.
const HIGHLIGHT_MIX = 0.4;
const HIGHLIGHT_DELTA = 0.045;

export function checkBoards(css: string): string[] {
    const errors: string[] = [];
    const all = rules(css);
    const boardRules = all.filter((r) => attrIds(r, "board").length > 0);
    const ids = BOARDS.map((b) => b.id as string);

    for (const r of boardRules) {
        for (const id of attrIds(r, "board")) {
            if (!ids.includes(id))
                errors.push(`[data-board="${id}"] exists in CSS but not in BOARDS`);
        }
    }

    // The default board is also :root, and must come before every other board block.
    const first = boardRules[0];
    if (
        !first ||
        !first.selectors.includes(":root") ||
        !attrIds(first, "board").includes(DEFAULT_BOARD)
    ) {
        errors.push(
            `the first board block must be ':root, [data-board="${DEFAULT_BOARD}"]' (the default)`,
        );
    }

    for (const { id } of BOARDS) {
        const own = boardRules.filter((r) => attrIds(r, "board").includes(id));
        if (own.length === 0) {
            errors.push(`${id}: no [data-board="${id}"] block in globals.css`);
            continue;
        }
        const vars: Vars = new Map(own.flatMap((r) => [...r.vars]));
        const missing = BOARD_VARS.filter((v) => !vars.has(v));
        for (const v of missing) errors.push(`${id}: missing ${v}`);
        if (missing.length) continue;
        try {
            const value = (name: string) => resolve(name, vars);
            for (const v of ["--square-light", "--square-dark", "--board-highlight"]) {
                if (!isOpaque(value(v))) errors.push(`${id}: ${v} must be an opaque oklch colour`);
            }
            const r = contrast(
                oklchToLinear(value("--square-light")),
                oklchToLinear(value("--square-dark")),
            );
            if (r < 1.8) {
                errors.push(
                    `${id}: --square-light on --square-dark is ${r.toFixed(2)}:1 (needs 1.8:1)`,
                );
            }
            const hi = oklab(value("--board-highlight"));
            for (const sq of ["--square-light", "--square-dark"]) {
                const s = oklab(value(sq));
                const tint = s.map((c, i) => c + HIGHLIGHT_MIX * (hi[i]! - c));
                const d = Math.hypot(...tint.map((t, i) => t - s[i]!));
                if (d < HIGHLIGHT_DELTA) {
                    errors.push(
                        `${id}: --board-highlight is too close to ${sq} (its ${HIGHLIGHT_MIX * 100}% tint is OKLab ${d.toFixed(3)} away, needs ${HIGHLIGHT_DELTA})`,
                    );
                }
            }
        } catch (e) {
            errors.push(`${id}: ${(e as Error).message}`);
        }
    }
    return errors;
}

// --- Piece sets -----------------------------------------------------------------------------------

export function checkPieces(
    globals: string,
    pieces: string,
    exists: (path: string) => boolean,
): string[] {
    const errors: string[] = [];
    if (!/@import\s+["']\.\/pieces\.css["']/.test(globals)) {
        errors.push('globals.css does not @import "./pieces.css"');
    }
    const all = rules(pieces).filter((r) => attrIds(r, "pieces").length > 0);
    const ids = PIECE_SETS.map((p) => p.id as string);
    for (const r of all) {
        for (const id of attrIds(r, "pieces")) {
            if (!ids.includes(id)) {
                errors.push(`[data-pieces="${id}"] exists in pieces.css but not in PIECE_SETS`);
            }
        }
    }
    const first = all[0];
    if (
        !first ||
        !first.selectors.includes(":root") ||
        !attrIds(first, "pieces").includes(DEFAULT_PIECES)
    ) {
        errors.push(
            `the first piece block must be ':root, [data-pieces="${DEFAULT_PIECES}"]' (the default)`,
        );
    }

    for (const { id } of PIECE_SETS) {
        const own = all.filter((r) => attrIds(r, "pieces").includes(id));
        if (own.length === 0) {
            errors.push(`${id}: no [data-pieces="${id}"] block in pieces.css`);
            continue;
        }
        const vars: Vars = new Map(own.flatMap((r) => [...r.vars]));
        const absent: string[] = [];
        for (const key of PIECE_KEYS) {
            const name = `--piece-${key}`;
            const v = vars.get(name);
            const want = `/pieces/${id}/${key}.svg`;
            if (v === undefined) {
                errors.push(`${id}: missing ${name}`);
            } else if (v !== `url("${want}")`) {
                errors.push(`${id}: ${name} is ${v}, expected url("${want}")`);
            } else if (!exists(join(PUBLIC, want))) {
                absent.push(
                    `${id}: ${name} points at apps/web/public${want}, which does not exist`,
                );
            }
        }
        // A set with no files at all is one problem, not twelve.
        if (absent.length === PIECE_KEYS.length) {
            errors.push(`${id}: none of the 12 files exist in apps/web/public/pieces/${id}/`);
        } else {
            errors.push(...absent);
        }
        if (!exists(join(PUBLIC, "pieces", id, "LICENSE"))) {
            errors.push(`${id}: apps/web/public/pieces/${id}/LICENSE is missing`);
        }
    }
    return errors;
}

// --- No gradients -------------------------------------------------------------------------------

const GRADIENT = /(?:linear|radial|conic|repeating-linear|repeating-radial)-gradient\(/;

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return /\.(tsx?|css)$/.test(name) ? [path] : [];
    });
}

export function findGradients(files: { path: string; text: string }[]): string[] {
    return files
        .filter((f) => GRADIENT.test(f.text))
        .map(
            (f) =>
                `${f.path.replace(WEB + "/", "apps/web/")}: uses a CSS gradient (the design is flat)`,
        );
}

// --- Run --------------------------------------------------------------------------------------

let failed = false;
const say = (ok: boolean, msg: string) => {
    if (!ok) failed = true;
    console.log(`${ok ? "  ok  " : "  FAIL"} ${msg}`);
};
const report = (errors: string[], msg: string) => {
    say(errors.length === 0, `${msg}${errors.length ? ":" : ""}`);
    for (const e of errors) console.log(`         ${e}`);
};

console.log("check-themes");
const css = readFileSync(CSS_PATH, "utf8");
const piecesCss = readFileSync(PIECES_PATH, "utf8");
report(checkModes(css), "dark and light: blocks, contrast and theme-color");
report(checkBoards(css), `${BOARDS.length} boards: blocks, variables, squares and highlight`);
report(
    checkPieces(css, piecesCss, existsSync),
    `${PIECE_SETS.length} piece sets: blocks, files and licences`,
);

const sources = ["app", "components", "lib"].flatMap((d) =>
    sourceFiles(join(WEB, d)).map((path) => ({ path, text: readFileSync(path, "utf8") })),
);
report(findGradients(sources), `no gradients in ${sources.length} web source files`);

// Mutation tests: each breakage must be reported.
say(
    findGradients([{ path: join(WEB, "x.tsx"), text: "background: radial-gradient(red, blue)" }])
        .length === 1,
    "catches a gradient",
);
const caught = (label: string, errors: string[], expect: RegExp) =>
    say(
        errors.some((e) => expect.test(e)),
        `catches ${label}`,
    );
const swap = (text: string, from: RegExp | string, to: string) => {
    const out = text.replace(from, to);
    if (out === text) throw new Error(`mutation did not apply: ${from}`);
    return out;
};
const allExist = () => true;

caught(
    "unreadable text",
    checkModes(
        swap(
            css,
            /(\[data-theme="light"\]\s*\{[^}]*?--foreground:)[^;]+;/,
            "$1 oklch(0.95 0.01 85);",
        ),
    ),
    /light: --foreground on --background/,
);
caught(
    "a missing light block",
    checkModes(swap(css, /^\[data-theme="light"\]/m, '[data-theme="gone"]')),
    /light: no/,
);
caught(
    "a board variable in a site block",
    checkModes(swap(css, "color-scheme: dark;", "color-scheme: dark; --square-light: red;")),
    /sets board variable --square-light/,
);
caught(
    "a flat board",
    checkBoards(
        swap(
            css,
            /(\[data-board="walnut"\]\s*\{[^}]*?--square-dark:)[^;]+;/,
            "$1 oklch(0.88 0.04 86);",
        ),
    ),
    /walnut: --square-light on --square-dark/,
);
caught(
    "a missing board block",
    checkBoards(swap(css, /^\[data-board="slate"\]/m, '[data-board="gone"]')),
    /slate: no/,
);
caught(
    "a board missing --board-highlight",
    checkBoards(swap(css, /(\[data-board="blue"\]\s*\{[^}]*?)--board-highlight:[^;]+;/, "$1")),
    /blue: missing --board-highlight/,
);
caught(
    "a highlight that matches a square",
    checkBoards(
        swap(
            css,
            /(\[data-board="tan"\]\s*\{[^}]*?--board-highlight:)[^;]+;/,
            "$1 oklch(0.87 0.06 80);",
        ),
    ),
    /tan: --board-highlight is too close to --square-light/,
);
caught(
    "a default board that is not first",
    checkBoards(swap(css, ':root,\n[data-board="walnut"]', '[data-board="walnut"]')),
    /first board block/,
);
caught(
    "a piece URL for the wrong file",
    checkPieces(css, swap(piecesCss, "/pieces/fantasy/wN.svg", "/pieces/fantasy/wn.svg"), allExist),
    /fantasy: --piece-wN is url/,
);
caught(
    "a piece file that does not exist",
    checkPieces(css, piecesCss, (p) => !p.endsWith(join("pieces", "celtic", "bQ.svg"))),
    /celtic: --piece-bQ points at .* which does not exist/,
);
caught(
    "a piece set without a LICENSE",
    checkPieces(css, piecesCss, (p) => !p.endsWith(join("pieces", "totoy", "LICENSE"))),
    /totoy: .*LICENSE is missing/,
);
caught(
    "a theme-color that drifted from the CSS",
    checkModes(swap(css, /(:root\s*\{[^}]*?--background:)[^;]+;/, "$1 oklch(0.24 0.05 300);")),
    /dark: MODE_BACKGROUND .* drifted/,
);
caught(
    "an unknown appearance block",
    checkModes(css + '\n[data-theme="sepia"] { --background: oklch(0.9 0.03 80); }\n'),
    /\[data-theme="sepia"\] is not a mode/,
);
caught(
    "an unknown board block",
    checkBoards(css + '\n[data-board="mystery"] { --square-light: oklch(0.9 0 0); }\n'),
    /\[data-board="mystery"\] exists in CSS but not in BOARDS/,
);
caught(
    "a see-through square colour",
    checkBoards(
        swap(
            css,
            /(\[data-board="green"\]\s*\{[^}]*?--square-light:)[^;]+;/,
            "$1 oklch(0.93 0.03 110 / 50%);",
        ),
    ),
    /green: --square-light must be an opaque/,
);
caught(
    "pieces.css not imported",
    checkPieces(swap(css, '@import "./pieces.css";', ""), piecesCss, allExist),
    /does not @import/,
);
caught(
    "an unknown piece block",
    checkPieces(
        css,
        piecesCss + '\n[data-pieces="mystery"] { --piece-wK: url("/x.svg"); }\n',
        allExist,
    ),
    /\[data-pieces="mystery"\] exists in pieces.css but not in PIECE_SETS/,
);
caught(
    "a missing piece block",
    checkPieces(
        css,
        swap(piecesCss, /^\[data-pieces="totoy"\]/m, '[data-pieces="gone"]'),
        allExist,
    ),
    /totoy: no/,
);

if (failed) {
    console.error("check-themes: FAILED");
    process.exit(1);
}
console.log("check-themes: ok");
