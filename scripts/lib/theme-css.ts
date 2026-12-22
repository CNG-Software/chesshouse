// The CSS parsing and colour maths shared by scripts/check-themes.ts (the theme gate) and
// scripts/export-ios.ts (which writes the site's palette into the iOS app). Moved here
// unchanged from check-themes, so both read globals.css the same way.

export type Rgb = [number, number, number];
export type Vars = Map<string, string>;
export type Rule = { selectors: string[]; vars: Vars };

// Every innermost `selectors { declarations }` rule, in source order, comments stripped.
// Nested at-rules (@theme, @keyframes, @layer) yield their inner rules, which never match the
// selectors this gate looks for.
export function rules(css: string): Rule[] {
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
export const attrIds = (rule: Rule, attr: string) =>
    rule.selectors.flatMap((s) => {
        const m = new RegExp(`^\\[data-${attr}="([^"]*)"\\]$`).exec(s);
        return m ? [m[1]!] : [];
    });

export function resolve(name: string, vars: Vars, depth = 0): string {
    const v = vars.get(name);
    if (v === undefined) throw new Error(`${name} is not defined`);
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(v);
    if (ref && depth < 10) return resolve(ref[1]!, vars, depth + 1);
    return v;
}

// oklch(L C H [/ A]) -> OKLab, then linear sRGB (clamped).
export function oklab(value: string): Rgb {
    const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(value);
    if (!m) throw new Error(`not an oklch colour: ${value}`);
    const [L, C, H] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
}
export function oklchToLinear(value: string): Rgb {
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
export const isOpaque = (value: string) => /^oklch\([^/]*\)$/.test(value);
// The alpha of an oklch colour, 1 when it has none.
export function alpha(value: string): number {
    const m = /\/\s*([\d.]+)(%?)\s*\)$/.exec(value);
    if (!m) return 1;
    return m[2] ? Number(m[1]) / 100 : Number(m[1]);
}
// Linear sRGB -> OKLab (Ottosson's matrices), for colours that were blended in sRGB.
export function linearToOklab([r, g, b]: Rgb): Rgb {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}
export const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
export const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
// A translucent colour painted over an opaque linear-sRGB one, as linear sRGB. The blend is
// done the way browsers composite: in gamma-encoded sRGB (not linear light, not OKLab).
export function blend(top: string, under: Rgb): Rgb {
    const a = alpha(top);
    const [t, u] = [oklchToLinear(top).map(encode), under.map(encode)];
    return u.map((x, i) => decode(x + a * (t[i]! - x))) as Rgb;
}
// The same, in OKLab, over an oklch colour.
export const over = (top: string, under: string): Rgb =>
    linearToOklab(blend(top, oklchToLinear(under)));
export const distance = (x: Rgb, y: Rgb) => Math.hypot(...x.map((v, i) => v - y[i]!));

export const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export function contrast(x: Rgb, y: Rgb): number {
    const [a, b] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
    return (a + 0.05) / (b + 0.05);
}
export const toSrgb8 = (c: Rgb) =>
    c.map((x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
export const fromHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Site rules: the plain :root block(s) (Dark) and every [data-theme] block; Light is its own
// block(s) on top of :root. `light` and `lightOwn` are null when there is no light block.
export function siteModes(all: Rule[]) {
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
