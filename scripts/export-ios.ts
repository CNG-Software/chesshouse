// Writes the iOS app's generated inputs from the website's sources (apps/ios/CONTRACT.md), so
// the app never retypes the palette, the boards, the piece sets or the lessons:
//   - Chesshouse/Design/Generated/Theme.generated.swift: GeneratedTheme, from
//     apps/web/app/globals.css and apps/web/lib/theme-config.ts, colours converted to sRGB
//   - Chesshouse/Resources/Generated/Pieces.xcassets: one vector imageset per piece set and
//     piece, named "<set>-<key>", from apps/web/public/pieces/<set>/<key>.svg
//   - Chesshouse/Resources/Generated/PieceLicenses/<set>-LICENSE.txt
//   - Chesshouse/Resources/Generated/openings.json: packages/openings/generated/app/openings.json
//     (the content build writes it; run `pnpm content` first)
//   - Chesshouse/Resources/Generated/puzzles.json: packages/openings/generated/app/puzzles.json
//     (every opening's puzzles, from the content build), and puzzle-ids.json, {slug: [id]},
//     easiest first: enough to count and pick with, so the app opens the large file only to play
//   - Chesshouse/Resources/Generated/catalog-names.json: {epd: full Lichess name} from
//     packages/openings/generated/catalog.json (CC0), for naming a game's positions
//     (Games/OpeningNames.swift; later entries win, as catalog.ts's nameOf does)
//   - Chesshouse/Account/Generated/SupabaseConfig.generated.swift: the Supabase URL and
//     publishable key, from the environment or apps/web/.env.local (nil when unset, so the app
//     is guest-only). The key is public by design; this script never prints either value.
//   - Chesshouse/Games/Generated/GamesConfig.generated.swift: the "Your games" flag
//     (NEXT_PUBLIC_CHESSCOM_GAMES, "1" = on, absent = off) and the Chess.com User-Agent contact
//     (CHESSCOM_CONTACT), read the same way and never printed.
// Run it through `pnpm --filter @chesshouse/ios generate`. It clears the Generated folders it
// owns first, so a removed board or piece set doesn't linger.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
    BOARDS,
    BOARD_VARS,
    DEFAULT_BOARD,
    DEFAULT_PIECES,
    PIECE_KEYS,
    PIECE_SETS,
} from "../apps/web/lib/theme-config";
import {
    alpha,
    oklchToLinear,
    resolve,
    rules,
    siteModes,
    toSrgb8,
    type Vars,
} from "./lib/theme-css";

const ROOT = join(import.meta.dirname, "..");
const WEB = join(ROOT, "apps/web");
const IOS = join(ROOT, "apps/ios");
const DESIGN_OUT = join(IOS, "Chesshouse/Design/Generated");
const RESOURCES_OUT = join(IOS, "Chesshouse/Resources/Generated");
const ACCOUNT_OUT = join(IOS, "Chesshouse/Account/Generated");
const GAMES_OUT = join(IOS, "Chesshouse/Games/Generated");
const APP_JSON = join(ROOT, "packages/openings/generated/app/openings.json");
const PUZZLES_JSON = join(ROOT, "packages/openings/generated/app/puzzles.json");
const CATALOG_JSON = join(ROOT, "packages/openings/generated/catalog.json");

// Palette.swift's Token raw values: the CSS variables the app uses, without "--".
const TOKENS = [
    "background",
    "foreground",
    "card",
    "popover",
    "primary",
    "primary-foreground",
    "secondary",
    "muted",
    "muted-foreground",
    "faint-foreground",
    "destructive",
    "success",
    "border",
    "input",
    "overlay",
] as const;

// BoardTheme's fields, in its initialiser's order, against BOARD_VARS.
const BOARD_FIELDS: [field: string, cssVar: (typeof BOARD_VARS)[number]][] = [
    ["squareLight", "--square-light"],
    ["squareDark", "--square-dark"],
    ["highlight", "--board-highlight"],
    ["ink", "--board-ink"],
    ["frame", "--frame"],
    ["frameInlay", "--frame-inlay"],
    ["frameEdge", "--frame-edge"],
];

type RGBA = { hex: number; alpha: number };

// A CSS colour as sRGB hex plus alpha. globals.css writes colours as oklch (out-of-gamut
// channels clamp, as check-themes measures them) and "transparent" for a missing frame inlay.
function rgba(value: string, where: string): RGBA {
    const v = value.trim();
    if (v === "transparent") return { hex: 0, alpha: 0 };
    const hex = /^#([0-9a-f]{6})$/i.exec(v);
    if (hex) return { hex: parseInt(hex[1]!, 16), alpha: 1 };
    if (!/^oklch\(/.test(v)) throw new Error(`${where}: can't convert "${v}" to sRGB`);
    const [r, g, b] = toSrgb8(oklchToLinear(v)) as [number, number, number];
    return { hex: (r << 16) | (g << 8) | b, alpha: Math.round(alpha(v) * 1000) / 1000 };
}

const swiftString = (s: string) =>
    `"${s.replace(/[\\"\u0000-\u001f\u007f]/g, (c) => {
        if (c === "\\") return "\\\\";
        if (c === '"') return '\\"';
        if (c === "\n") return "\\n";
        if (c === "\r") return "\\r";
        if (c === "\t") return "\\t";
        return `\\u{${c.charCodeAt(0).toString(16)}}`;
    })}"`;
const swiftRgba = ({ hex, alpha }: RGBA) =>
    `RGBA(hex: 0x${hex.toString(16).toUpperCase().padStart(6, "0")}, alpha: ${alpha})`;

function tokenTable(vars: Vars, mode: string): string {
    const rows = TOKENS.map((t) => {
        const c = rgba(resolve(`--${t}`, vars), `${mode} --${t}`);
        return `        ${swiftString(t)}: ${swiftRgba(c)},`;
    });
    return `[\n${rows.join("\n")}\n    ]`;
}

function themeSwift(css: string): string {
    const all = rules(css);
    const { root, light } = siteModes(all);
    if (!light) throw new Error('globals.css has no [data-theme="light"] block');

    const boards = BOARDS.map(({ id, name }) => {
        const own = all.filter((r) => r.selectors.includes(`[data-board="${id}"]`));
        if (own.length === 0) throw new Error(`globals.css has no [data-board="${id}"] block`);
        const vars: Vars = new Map(own.flatMap((r) => [...r.vars]));
        const fields = BOARD_FIELDS.map(
            ([field, v]) => `${field}: ${swiftRgba(rgba(resolve(v, vars), `${id} ${v}`))}`,
        );
        return [
            `        BoardTheme(`,
            `            id: ${swiftString(id)}, name: ${swiftString(name)},`,
            ...fields.map((f, i) => `            ${f}${i < fields.length - 1 ? "," : ""}`),
            `        ),`,
        ].join("\n");
    });
    // The default board first, then the rest in BOARDS order (BOARDS already starts with it).
    const ordered = [
        ...boards.filter((_, i) => BOARDS[i]!.id === DEFAULT_BOARD),
        ...boards.filter((_, i) => BOARDS[i]!.id !== DEFAULT_BOARD),
    ];

    const sets = PIECE_SETS.map((p) =>
        [
            `        PieceSetInfo(`,
            `            id: ${swiftString(p.id)}, name: ${swiftString(p.name)},`,
            `            author: ${swiftString(p.author)}, licence: ${swiftString(p.licence)},`,
            `            licenceUrl: ${swiftString(p.licenceUrl)},`,
            `            source: ${swiftString(p.source)}`,
            `        ),`,
        ].join("\n"),
    );

    return `// GENERATED by scripts/export-ios.ts from apps/web/app/globals.css and
// apps/web/lib/theme-config.ts (\`pnpm --filter @chesshouse/ios generate\`). Do not edit.
// swift-format-ignore-file

enum GeneratedTheme {
    static let dark: [String: RGBA] = ${tokenTable(root, "dark")}

    static let light: [String: RGBA] = ${tokenTable(light, "light")}

    static let boards: [BoardTheme] = [
${ordered.join("\n")}
    ]

    static let defaultBoard = ${swiftString(DEFAULT_BOARD)}

    static let pieceSets: [PieceSetInfo] = [
${sets.join("\n")}
    ]

    static let defaultPieces = ${swiftString(DEFAULT_PIECES)}
}
`;
}

const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const XCODE_INFO = { author: "xcode", version: 1 };

function writePieces(): number {
    const catalog = join(RESOURCES_OUT, "Pieces.xcassets");
    const licences = join(RESOURCES_OUT, "PieceLicenses");
    mkdirSync(catalog, { recursive: true });
    mkdirSync(licences, { recursive: true });
    writeFileSync(join(catalog, "Contents.json"), json({ info: XCODE_INFO }));
    let n = 0;
    for (const { id } of PIECE_SETS) {
        const dir = join(WEB, "public/pieces", id);
        for (const key of PIECE_KEYS) {
            const name = `${id}-${key}`;
            const set = join(catalog, `${name}.imageset`);
            mkdirSync(set);
            copyFileSync(join(dir, `${key}.svg`), join(set, `${name}.svg`));
            writeFileSync(
                join(set, "Contents.json"),
                json({
                    images: [{ filename: `${name}.svg`, idiom: "universal" }],
                    info: XCODE_INFO,
                    properties: { "preserves-vector-representation": true },
                }),
            );
            n++;
        }
        copyFileSync(join(dir, "LICENSE"), join(licences, `${id}-LICENSE.txt`));
    }
    return n;
}

// NEXT_PUBLIC_SUPABASE_URL / _PUBLISHABLE_KEY, as the website reads them: the environment first,
// then apps/web/.env.local (plain KEY=VALUE lines, optionally quoted). Values are never logged.
function envFile(path: string): Map<string, string> {
    const vars = new Map<string, string>();
    if (!existsSync(path)) return vars;
    for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
        const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(raw);
        if (!m) continue;
        let value = m[2]!;
        const quoted = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(value);
        if (quoted) value = quoted[2]!;
        else value = value.replace(/\s+#.*$/, "");
        vars.set(m[1]!, value);
    }
    return vars;
}

function isSecretKey(key: string): boolean {
    if (key.startsWith("sb_secret_")) return true;
    const part = key.split(".")[1];
    if (key.split(".").length !== 3 || !part) return false;
    try {
        const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as {
            role?: unknown;
        };
        return payload.role === "service_role";
    } catch {
        return false;
    }
}

// A variable from the environment, else apps/web/.env.local; null when unset or blank.
const localEnv = envFile(join(WEB, ".env.local"));
function readEnv(key: string): string | null {
    const v = (process.env[key] ?? localEnv.get(key) ?? "").trim();
    return v === "" ? null : v;
}

function supabaseSwift(): { swift: string; configured: boolean } {
    const read = readEnv;
    const url = read("NEXT_PUBLIC_SUPABASE_URL");
    const key = read("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    // Non-negotiable 7: never ship a secret. Refuse a secret or service-role key without
    // printing it.
    if (key !== null && isSecretKey(key)) {
        console.error(
            "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a secret or service-role key. Use the publishable key.",
        );
        process.exit(1);
    }
    // Both or neither, like the website: half a config is guest-only.
    const configured = url !== null && key !== null;
    const lit = (v: string | null) => (configured && v !== null ? swiftString(v) : "nil");
    return {
        configured,
        swift: `// GENERATED by scripts/export-ios.ts from NEXT_PUBLIC_SUPABASE_URL and
// NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (the environment, else apps/web/.env.local). Do not edit.
// nil means accounts are off and the app is guest-only. The publishable key is public by design.
// swift-format-ignore-file

enum SupabaseConfig {
    static let url: String? = ${lit(url)}
    static let publishableKey: String? = ${lit(key)}
}
`,
    };
}

// "Your games" stays off unless the flag is exactly "1", like the website (flagged off in
// production until Chess.com agrees in writing).
function gamesSwift(): { swift: string; enabled: boolean } {
    const enabled = readEnv("NEXT_PUBLIC_CHESSCOM_GAMES") === "1";
    const contact = readEnv("CHESSCOM_CONTACT");
    return {
        enabled,
        swift: `// GENERATED by scripts/export-ios.ts from NEXT_PUBLIC_CHESSCOM_GAMES and CHESSCOM_CONTACT
// (the environment, else apps/web/.env.local). Do not edit.
// enabled is false unless the flag is "1"; contact goes in the Chess.com User-Agent when set.
// swift-format-ignore-file

enum GamesConfig {
    static let enabled: Bool = ${enabled ? "true" : "false"}
    static let contact: String? = ${contact === null ? "nil" : swiftString(contact)}
}
`,
    };
}

// The Lichess catalog as one {epd: name} map: the iPhone's twin of the website's /data/catalog
// route. The catalog runs shallow to deep, so a later entry for the same position wins, as in
// catalog.ts's nameOf.
function catalogNames(): { json: string; count: number } {
    const entries = JSON.parse(readFileSync(CATALOG_JSON, "utf8")) as {
        epd: string;
        name: string;
    }[];
    const names: Record<string, string> = {};
    for (const e of entries) names[e.epd] = e.name;
    return { json: JSON.stringify(names), count: Object.keys(names).length };
}

// The puzzle ids of every opening, in the file's order (easiest first).
function puzzleIds(): { json: string; count: number } {
    const all = JSON.parse(readFileSync(PUZZLES_JSON, "utf8")) as Record<string, { id: string }[]>;
    const ids = Object.fromEntries(
        Object.entries(all).map(([slug, list]) => [slug, list.map((p) => p.id)]),
    );
    const count = Object.values(ids).flat().length;
    if (count === 0) {
        console.error(`export-ios: ${PUZZLES_JSON} has no puzzles; run \`pnpm content\` first`);
        process.exit(1);
    }
    return { json: JSON.stringify(ids), count };
}

// --- Run ---------------------------------------------------------------------------------------

for (const file of [APP_JSON, PUZZLES_JSON, CATALOG_JSON]) {
    if (!existsSync(file)) {
        console.error(`export-ios: ${file} is missing; run \`pnpm content\` first`);
        process.exit(1);
    }
}
const swift = themeSwift(readFileSync(join(WEB, "app/globals.css"), "utf8"));

const supabase = supabaseSwift();
const games = gamesSwift();
const puzzles = puzzleIds();

for (const dir of [DESIGN_OUT, RESOURCES_OUT, ACCOUNT_OUT, GAMES_OUT]) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
}
writeFileSync(join(DESIGN_OUT, "Theme.generated.swift"), swift);
writeFileSync(join(ACCOUNT_OUT, "SupabaseConfig.generated.swift"), supabase.swift);
writeFileSync(join(GAMES_OUT, "GamesConfig.generated.swift"), games.swift);
const pieces = writePieces();
copyFileSync(APP_JSON, join(RESOURCES_OUT, "openings.json"));
copyFileSync(PUZZLES_JSON, join(RESOURCES_OUT, "puzzles.json"));
writeFileSync(join(RESOURCES_OUT, "puzzle-ids.json"), puzzles.json);
const names = catalogNames();
writeFileSync(join(RESOURCES_OUT, "catalog-names.json"), names.json);
const kb = Math.round(readFileSync(APP_JSON).length / 1024);
console.log(
    `export-ios: theme (${TOKENS.length} tokens x 2 modes, ${BOARDS.length} boards, ` +
        `${PIECE_SETS.length} piece sets), ${pieces} piece images, openings.json (${kb} KB), ` +
        `puzzles.json (${puzzles.count} puzzles), ` +
        `catalog-names.json (${names.count} positions), ` +
        `accounts ${supabase.configured ? "on" : "off (no Supabase config)"}, ` +
        `your games ${games.enabled ? "on" : "off"}`,
);
