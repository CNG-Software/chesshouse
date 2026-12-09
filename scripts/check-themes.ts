// Gate for the site themes (docs/decisions/design-system-ui.md). For every theme in
// apps/web/lib/theme-config.ts it reads the matching block in apps/web/app/globals.css
// (Forest = :root, others = [data-theme="<id>"] on top of :root) and checks:
//   - the CSS blocks and the THEMES list match exactly, and the boot script knows every id
//   - text contrast (WCAG AA, 4.5:1): foreground, muted text and the accent on the page and
//     on cards, and text on the accent (buttons)
//   - the board pattern reads (light vs dark squares >= 1.8:1)
//   - the picker swatches are close to the real CSS colours (no silent drift)
//   - no CSS gradients anywhere in apps/web (the design is flat colour; owner's rule)
// It then breaks a copy of the CSS on purpose and confirms each breakage is caught.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { THEMES, THEME_BOOT_SCRIPT } from "../apps/web/lib/theme-config";

type Rgb = [number, number, number];
type Vars = Map<string, string>;

const CSS_PATH = join(import.meta.dirname, "../apps/web/app/globals.css");

function blocks(css: string): Map<string, Vars> {
    const out = new Map<string, Vars>();
    const re = /(:root|\[data-theme="([a-z-]+)"\])\s*\{([^}]*)\}/g;
    for (const m of css.matchAll(re)) {
        const id = m[2] ?? ":root";
        const vars: Vars = new Map();
        for (const d of m[3]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g))
            vars.set(d[1]!, d[2]!.trim());
        out.set(id, vars);
    }
    return out;
}

function resolve(name: string, vars: Vars, depth = 0): string {
    const v = vars.get(name);
    if (v === undefined) throw new Error(`${name} is not defined`);
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(v);
    if (ref && depth < 10) return resolve(ref[1]!, vars, depth + 1);
    return v;
}

// oklch(L C H [/ A]) -> linear sRGB, clamped. Alpha is ignored (only opaque colours are checked).
function oklchToLinear(value: string): Rgb {
    const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(value);
    if (!m) throw new Error(`not an oklch colour: ${value}`);
    const [L, C, H] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const a = C * Math.cos((H * Math.PI) / 180);
    const b = C * Math.sin((H * Math.PI) / 180);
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

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function contrast(x: Rgb, y: Rgb): number {
    const [a, b] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
    return (a + 0.05) / (b + 0.05);
}
const toSrgb8 = (c: Rgb) =>
    c.map((x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
const fromHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function checkThemes(css: string): string[] {
    const errors: string[] = [];
    const all = blocks(css);
    const root = all.get(":root");
    if (!root) return ["globals.css has no :root block"];

    const ids = THEMES.map((t) => t.id);
    for (const id of all.keys()) {
        if (id !== ":root" && !ids.includes(id as never)) {
            errors.push(`[data-theme="${id}"] exists in CSS but not in THEMES`);
        }
    }

    for (const theme of THEMES) {
        const isDefault = theme.id === "forest";
        const own = isDefault ? root : all.get(theme.id);
        if (!own) {
            errors.push(`${theme.id}: no [data-theme="${theme.id}"] block in globals.css`);
            continue;
        }
        if (!THEME_BOOT_SCRIPT.includes(`"${theme.id}"`)) {
            errors.push(`${theme.id}: missing from the boot script`);
        }
        const vars: Vars = new Map([...root, ...own]);
        const color = (name: string) => oklchToLinear(resolve(name, vars));
        try {
            const pairs: [string, string, number][] = [
                ["--foreground", "--background", 4.5],
                ["--foreground", "--card", 4.5],
                ["--muted-foreground", "--background", 4.5],
                ["--muted-foreground", "--card", 4.5],
                ["--primary", "--background", 4.5],
                ["--primary", "--card", 4.5],
                ["--primary-foreground", "--primary", 4.5],
                ["--square-light", "--square-dark", 1.8],
            ];
            for (const [fg, bg, min] of pairs) {
                const r = contrast(color(fg), color(bg));
                if (r < min) {
                    errors.push(
                        `${theme.id}: ${fg} on ${bg} is ${r.toFixed(2)}:1 (needs ${min}:1)`,
                    );
                }
            }
            const swatches: [keyof typeof theme.swatch, string][] = [
                ["background", "--background"],
                ["accent", "--primary"],
                ["light", "--square-light"],
                ["dark", "--square-dark"],
            ];
            for (const [key, cssVar] of swatches) {
                const want = toSrgb8(color(cssVar));
                const got = fromHex(theme.swatch[key]);
                const dist = Math.hypot(...want.map((w, i) => w - got[i]!));
                if (dist > 30) {
                    const hex = `#${want.map((x) => x.toString(16).padStart(2, "0")).join("")}`;
                    errors.push(
                        `${theme.id}: swatch.${key} ${theme.swatch[key]} drifted from ${cssVar} (${hex})`,
                    );
                }
            }
        } catch (e) {
            errors.push(`${theme.id}: ${(e as Error).message}`);
        }
    }
    return errors;
}

// --- No gradients -------------------------------------------------------------------------------

const WEB = join(import.meta.dirname, "../apps/web");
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

console.log("check-themes");
const css = readFileSync(CSS_PATH, "utf8");
const errors = checkThemes(css);
say(
    errors.length === 0,
    `${THEMES.length} themes: blocks, contrast and swatches${errors.length ? ":" : ""}`,
);
for (const e of errors) console.log(`         ${e}`);

const sources = ["app", "components", "lib"].flatMap((d) =>
    sourceFiles(join(WEB, d)).map((path) => ({ path, text: readFileSync(path, "utf8") })),
);
const gradients = findGradients(sources);
say(
    gradients.length === 0,
    `no gradients in ${sources.length} web source files${gradients.length ? ":" : ""}`,
);
for (const g of gradients) console.log(`         ${g}`);

// Mutation tests: each breakage must be reported.
say(
    findGradients([{ path: join(WEB, "x.tsx"), text: "background: radial-gradient(red, blue)" }])
        .length === 1,
    "catches a gradient",
);
const caught = (label: string, broken: string, expect: RegExp) =>
    say(
        checkThemes(broken).some((e) => expect.test(e)),
        `catches ${label}`,
    );
caught(
    "unreadable text",
    css.replace(
        /(\[data-theme="tournament"\]\s*\{[^}]*?--foreground:)[^;]+;/,
        "$1 oklch(0.95 0.01 85);",
    ),
    /tournament: --foreground on --background/,
);
caught(
    "a missing theme block",
    css.replace('[data-theme="rosewood"]', '[data-theme="gone"]'),
    /rosewood: no/,
);
caught(
    "a flat board",
    css.replace(/(:root\s*\{[^}]*?--square-dark:)[^;]+;/, "$1 oklch(0.88 0.04 86);"),
    /forest: --square-light on --square-dark/,
);

if (failed) {
    console.error("check-themes: FAILED");
    process.exit(1);
}
console.log("check-themes: ok");
