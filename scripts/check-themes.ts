// Gate for appearance, boards and piece sets (docs/decisions/design-system-ui.md). It reads
// apps/web/app/globals.css and apps/web/app/pieces.css against apps/web/lib/theme-config.ts:
//   - modes: Dark is the site :root block, Light is [data-theme="light"] on top of it; no other
//     [data-theme] block exists and site blocks set no board variable
//   - text contrast in both modes (WCAG AA, 4.5:1): foreground on every surface, muted text on
//     the page, cards and muted fills, the accent on the page and on cards, text on the accent
//     (buttons), and success and destructive on the page and on cards
//   - faint text (--faint-foreground) reads (>= 3:1) on the page and on cards, and is fainter
//     than muted text
//   - the surface ladder: card, muted and secondary each sit a visible OKLab step from the
//     surface below
//   - the translucent --border, composited over the page, is a visible hairline; --overlay (the
//     dialog scrim) is translucent
//   - MODE_BACKGROUND (the <meta name="theme-color"> hex) is close to each mode's --background
//   - glass (the phone's floating tab bar and header): the Dark :root and the Light block each
//     define --glass, --glass-border, --glass-edge and --glass-shadow themselves; --glass is
//     translucent, and composited over every board's squares and over white and black pieces
//     (also after the backdrop's saturate()), it keeps --foreground and --muted-foreground at
//     4.5:1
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
// The alpha of an oklch colour, 1 when it has none.
function alpha(value: string): number {
    const m = /\/\s*([\d.]+)(%?)\s*\)$/.exec(value);
    if (!m) return 1;
    return m[2] ? Number(m[1]) / 100 : Number(m[1]);
}
// Linear sRGB -> OKLab (Ottosson's matrices), for colours that were blended in sRGB.
function linearToOklab([r, g, b]: Rgb): Rgb {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
// A translucent colour painted over an opaque linear-sRGB one, as linear sRGB. The blend is
// done the way browsers composite: in gamma-encoded sRGB (not linear light, not OKLab).
function blend(top: string, under: Rgb): Rgb {
    const a = alpha(top);
    const [t, u] = [oklchToLinear(top).map(encode), under.map(encode)];
    return u.map((x, i) => decode(x + a * (t[i]! - x))) as Rgb;
}
// The same, in OKLab, over an oklch colour.
const over = (top: string, under: string): Rgb => linearToOklab(blend(top, oklchToLinear(under)));
const distance = (x: Rgb, y: Rgb) => Math.hypot(...x.map((v, i) => v - y[i]!));

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function contrast(x: Rgb, y: Rgb): number {
    const [a, b] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
    return (a + 0.05) / (b + 0.05);
}
const toSrgb8 = (c: Rgb) =>
    c.map((x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
const fromHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// --- Modes (site colours) -----------------------------------------------------------------------

// Faint text is for de-emphasised words that still have to be read (upcoming moves, counts,
// disabled labels): WCAG's 3:1 for large or non-essential text, and below muted text.
const FAINT_CONTRAST = 3;
// The surface ladder, as OKLab distances (about a step in L, since the surfaces are near-neutral).
// Cards also carry a hairline border, so a small step is enough to read them as a raised
// surface; muted fills (progress ticks, pills, hovers) have no border, so they need a larger
// one. 1.5 points of L is about the smallest step that still reads on a good display, and a
// surface copied from the one below (distance 0) or nudged by half a point fails. The palette
// sits at card/background 0.035 (dark) and 0.020 (light), muted/card 0.055 and 0.050,
// secondary/muted 0.020 and 0.025.
const LADDER: [string, string, number][] = [
    ["--card", "--background", 0.015],
    ["--muted", "--card", 0.035],
    ["--secondary", "--muted", 0.015],
];
// --border composited over the page must move the colour by at least this much (OKLab ΔE), so
// a hairline reads without looking drawn on. The palette sits at 0.091 (dark) and 0.074
// (light); a border at 3% alpha (0.02-0.03) fails.
const BORDER_DELTA = 0.05;

// Site rules: the plain :root block(s) (Dark) and every [data-theme] block; Light is its own
// block(s) on top of :root. `light` and `lightOwn` are null when there is no light block.
function siteModes(all: Rule[]) {
    const siteRoot = all.filter((r) => r.selectors.length === 1 && r.selectors[0] === ":root");
    const themed = all.filter((r) => attrIds(r, "theme").length > 0);
    const root: Vars = new Map(siteRoot.flatMap((r) => [...r.vars]));
    const lightRules = themed.filter((r) => attrIds(r, "theme").includes("light"));
    const lightOwn: Vars | null = lightRules.length
        ? new Map(lightRules.flatMap((r) => [...r.vars]))
        : null;
    const light = lightOwn ? new Map([...root, ...lightOwn]) : null;
    return { siteRoot, themed, root, light, lightOwn };
}

export function checkModes(css: string): string[] {
    const errors: string[] = [];
    const all = rules(css);
    const boardVars = new Set<string>(BOARD_VARS);

    const { siteRoot, themed, root, light } = siteModes(all);
    if (siteRoot.length === 0) return ["globals.css has no site :root block"];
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

    const modes: [ResolvedMode, Vars | null][] = [
        ["dark", root],
        ["light", light],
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
                ["--foreground", "--popover"],
                ["--foreground", "--muted"],
                ["--foreground", "--secondary"],
                ["--muted-foreground", "--muted"],
                ["--success", "--background"],
                ["--success", "--card"],
                ["--destructive", "--background"],
                ["--destructive", "--card"],
                ["--muted-foreground", "--popover"],
                ["--muted-foreground", "--secondary"],
                ["--primary", "--secondary"], // the current learner move in the move list
            ];
            for (const [fg, bg] of pairs) {
                const r = contrast(color(fg), color(bg));
                if (r < 4.5) {
                    errors.push(`${mode}: ${fg} on ${bg} is ${r.toFixed(2)}:1 (needs 4.5:1)`);
                }
            }

            // Faint text also sits on muted (row and chip hovers).
            for (const bg of ["--background", "--card", "--muted"]) {
                const r = contrast(color("--faint-foreground"), color(bg));
                if (r < FAINT_CONTRAST) {
                    errors.push(
                        `${mode}: --faint-foreground on ${bg} is ${r.toFixed(2)}:1 (needs ${FAINT_CONTRAST}:1)`,
                    );
                }
            }
            const faint = contrast(color("--faint-foreground"), color("--background"));
            const muted = contrast(color("--muted-foreground"), color("--background"));
            if (faint >= muted) {
                errors.push(
                    `${mode}: --faint-foreground (${faint.toFixed(2)}:1) must be fainter than --muted-foreground (${muted.toFixed(2)}:1) on --background`,
                );
            }

            const lab = (name: string) => oklab(resolve(name, vars));
            for (const [top, below, min] of LADDER) {
                const d = distance(lab(top), lab(below));
                if (d < min) {
                    errors.push(
                        `${mode}: ${top} is too close to ${below} (OKLab ${d.toFixed(3)}, needs ${min})`,
                    );
                }
            }

            const border = resolve("--border", vars);
            const bg = resolve("--background", vars);
            const edge = distance(over(border, bg), oklab(bg));
            if (edge < BORDER_DELTA) {
                errors.push(
                    `${mode}: --border over --background is ΔE ${edge.toFixed(3)} (needs ${BORDER_DELTA})`,
                );
            }
            if (alpha(resolve("--overlay", vars)) >= 1) {
                errors.push(`${mode}: --overlay must be translucent (oklch with / alpha)`);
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

// --- Glass -------------------------------------------------------------------------------------

// The phone's glass chrome floats over page content, chess boards included, so its labels
// (--foreground active, --muted-foreground inactive) must read over the worst backdrop: any
// board square, or a white or black piece. The blur only averages the backdrop, so a single
// flat colour under it is the worst case; the glass utilities also saturate() the backdrop,
// which is measured both ways (the CSS filter in gamma-encoded sRGB and in linear light).
const GLASS_TOKENS = ["--glass", "--glass-border", "--glass-edge", "--glass-shadow"];
const GLASS_LABELS = ["--foreground", "--muted-foreground"];
const GLASS_SATURATE = 1.8; // saturate(180%) in the glass utilities in globals.css
const PIECE_BACKDROPS: [string, Rgb][] = [
    ["white", [1, 1, 1]],
    ["black", [0, 0, 0]],
];

// The CSS saturate() matrix (Filter Effects), clamped, applied in `space`.
function saturate(c: Rgb, s: number, space: "srgb" | "linear"): Rgb {
    const x = space === "srgb" ? c.map(encode) : c;
    const m = [
        [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
        [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
        [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
    ];
    const y = m.map((row) =>
        Math.min(
            1,
            Math.max(
                0,
                row.reduce((sum, k, i) => sum + k * x[i]!, 0),
            ),
        ),
    );
    return (space === "srgb" ? y.map(decode) : y) as Rgb;
}

export function checkGlass(css: string): { errors: string[]; minimum: Record<string, number> } {
    const errors: string[] = [];
    const minimum: Record<string, number> = {};
    const all = rules(css);
    const { root, light, lightOwn } = siteModes(all);

    // Every board's squares, as named backdrops (checkBoards reports a missing block).
    const backdrops: [string, Rgb][] = [...PIECE_BACKDROPS];
    const boardRules = all.filter((r) => attrIds(r, "board").length > 0);
    for (const { id } of BOARDS) {
        const vars: Vars = new Map(
            boardRules.filter((r) => attrIds(r, "board").includes(id)).flatMap((r) => [...r.vars]),
        );
        for (const sq of ["--square-light", "--square-dark"]) {
            if (!vars.has(sq)) continue;
            try {
                backdrops.push([`${id} ${sq}`, oklchToLinear(resolve(sq, vars))]);
            } catch (e) {
                errors.push(`glass: ${id}: ${(e as Error).message}`);
            }
        }
    }

    const modes: [ResolvedMode, Vars | null, Vars | null][] = [
        ["dark", root, root],
        ["light", light, lightOwn],
    ];
    for (const [mode, vars, own] of modes) {
        if (!vars || !own) {
            errors.push(`${mode}: no [data-theme="${mode}"] block for the glass tokens`);
            continue;
        }
        // Light's glass differs from Dark's (white tint, ink hairline), so it may not inherit.
        const missing = GLASS_TOKENS.filter((t) => !own.has(t));
        for (const t of missing) {
            errors.push(
                `${mode}: ${t} is not defined in the ${mode === "dark" ? ":root" : '[data-theme="light"]'} block`,
            );
        }
        if (missing.includes("--glass")) continue;
        try {
            const glass = resolve("--glass", vars);
            if (alpha(glass) >= 1) {
                errors.push(`${mode}: --glass must be translucent (oklch with / alpha < 1)`);
            }
            let worst = { ratio: Infinity, label: "", backdrop: "" };
            for (const [name, under] of backdrops) {
                const variants = [
                    under,
                    saturate(under, GLASS_SATURATE, "srgb"),
                    saturate(under, GLASS_SATURATE, "linear"),
                ];
                for (const v of variants) {
                    const tint = blend(glass, v);
                    for (const label of GLASS_LABELS) {
                        const r = contrast(oklchToLinear(resolve(label, vars)), tint);
                        if (r < worst.ratio) worst = { ratio: r, label, backdrop: name };
                    }
                }
            }
            minimum[mode] = worst.ratio;
            if (worst.ratio < 4.5) {
                errors.push(
                    `${mode}: ${worst.label} on --glass over ${worst.backdrop} is ${worst.ratio.toFixed(2)}:1 (needs 4.5:1; minimum over every board square and piece)`,
                );
            }
        } catch (e) {
            errors.push(`${mode}: ${(e as Error).message}`);
        }
    }
    return { errors, minimum };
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
report(
    checkModes(css),
    "dark and light: blocks, contrast, surface ladder, borders, overlay and theme-color",
);
const glass = checkGlass(css);
const glassMin = Object.entries(glass.minimum)
    .map(([mode, r]) => `${mode} ${r.toFixed(2)}:1`)
    .join(", ");
report(
    glass.errors,
    `glass: tokens, translucency, labels over every board and piece (minimum ${glassMin})`,
);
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
// One swap inside a mode block: the light block when `light`, else the dark :root block.
const inMode = (light: boolean, name: string, value: string) =>
    swap(
        css,
        new RegExp(`(${light ? '\\[data-theme="light"\\]' : ":root"}\\s*\\{[^}]*?${name}:)[^;]+;`),
        `$1 ${value};`,
    );
caught(
    "unreadable text on a muted fill",
    checkModes(inMode(false, "--muted", "oklch(0.8 0.012 60)")),
    /dark: --foreground on --muted/,
);
caught(
    "unreadable text on a popover",
    checkModes(inMode(true, "--popover", "oklch(0.3 0.01 250)")),
    /light: --foreground on --popover/,
);
caught(
    "unreadable text on a secondary fill",
    checkModes(inMode(true, "--secondary", "oklch(0.4 0.01 250)")),
    /light: --foreground on --secondary/,
);
caught(
    "unreadable muted text on a muted fill",
    checkModes(inMode(false, "--muted-foreground", "oklch(0.4 0.015 75)")),
    /dark: --muted-foreground on --muted/,
);
caught(
    "an unreadable success colour",
    checkModes(inMode(true, "--success", "oklch(0.8 0.13 155)")),
    /light: --success on --background/,
);
caught(
    "an unreadable destructive colour",
    checkModes(inMode(false, "--destructive", "oklch(0.35 0.19 25)")),
    /dark: --destructive on --card/,
);
caught(
    "faint text that cannot be read",
    checkModes(inMode(true, "--faint-foreground", "oklch(0.8 0.012 260)")),
    /light: --faint-foreground on --background .*needs 3:1/,
);
caught(
    "faint text that is not fainter than muted text",
    checkModes(inMode(false, "--faint-foreground", "oklch(0.8 0.012 70)")),
    /dark: --faint-foreground .* must be fainter/,
);
caught(
    "a missing faint text colour",
    checkModes(swap(css, /(:root\s*\{[^}]*?)--faint-foreground:[^;]+;/, "$1")),
    /dark: --faint-foreground is not defined/,
);
caught(
    "a card that matches the page",
    checkModes(inMode(true, "--card", "oklch(0.985 0.003 250)")),
    /light: --card is too close to --background/,
);
caught(
    "a muted fill that matches the card",
    checkModes(inMode(false, "--muted", "oklch(0.235 0.01 60)")),
    /dark: --muted is too close to --card/,
);
caught(
    "a secondary fill that matches the muted one",
    checkModes(inMode(true, "--secondary", "oklch(0.948 0.005 250)")),
    /light: --secondary is too close to --muted/,
);
caught(
    "an invisible border",
    checkModes(inMode(false, "--border", "oklch(0.93 0.012 80 / 3%)")),
    /dark: --border over --background/,
);
caught(
    "an opaque overlay",
    checkModes(inMode(true, "--overlay", "oklch(0.2 0.02 260)")),
    /light: --overlay must be translucent/,
);
caught(
    "a too-clear glass in dark",
    checkGlass(inMode(false, "--glass", "oklch(0.19 0.008 60 / 20%)")).errors,
    /dark: --(muted-)?foreground on --glass over .*needs 4\.5:1/,
);
caught(
    "a too-clear glass in light",
    checkGlass(inMode(true, "--glass", "oklch(1 0 0 / 20%)")).errors,
    /light: --(muted-)?foreground on --glass over .*needs 4\.5:1/,
);
caught(
    "an opaque glass",
    checkGlass(inMode(false, "--glass", "oklch(0.19 0.008 60)")).errors,
    /dark: --glass must be translucent/,
);
caught(
    "a light block that inherits --glass-edge",
    checkGlass(swap(css, /(\[data-theme="light"\]\s*\{[^}]*?)--glass-edge:[^;]+;/, "$1")).errors,
    /light: --glass-edge is not defined/,
);
caught(
    "a missing dark --glass",
    checkGlass(swap(css, /(:root\s*\{[^}]*?)--glass:[^;]+;/, "$1")).errors,
    /dark: --glass is not defined/,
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
