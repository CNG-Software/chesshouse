// Appearance, board and piece-set lists, plus the pre-paint boot script. No React here, so
// server components (the root layout) can import it. Runtime switching and hooks live in
// lib/theme.ts. All three choices are CSS data attributes on <html>:
//   data-theme="light"      (Dark is :root, no attribute)        -> app/globals.css
//   data-board="<id>"       (Walnut is the default, no attribute) -> app/globals.css
//   data-pieces="<id>"      (Classic is the default, no attribute) -> app/pieces.css
// The board and piece blocks are not tied to <html>, so any element can preview one
// (<div data-board="blue">). Adding a board or piece set = a CSS block + an entry here (a
// piece set also needs its 12 SVGs and a LICENSE in public/pieces/<id>/) + passing check-themes.

// ---- Appearance (site colours) ----

export type Mode = "dark" | "light" | "system";
export type ResolvedMode = "dark" | "light";

export const MODES: readonly { id: Mode; name: string }[] = [
    { id: "light", name: "Light" },
    { id: "dark", name: "Dark" },
    { id: "system", name: "System" },
];

// Each resolved mode's page background as plain hex, for <meta name="theme-color">. Keep in
// step with --background in globals.css (check-themes checks the drift).
export const MODE_BACKGROUND: Record<ResolvedMode, string> = {
    dark: "#171310",
    light: "#f7f9fa",
};

export const DEFAULT_MODE: Mode = "dark";

// ---- Boards (square, frame and highlight colours; flat colour only) ----

export type BoardId =
    "walnut" | "tan" | "green" | "blue" | "slate" | "purpleheart" | "ebony" | "rosewood";

export const BOARDS: readonly { id: BoardId; name: string }[] = [
    { id: "walnut", name: "Walnut" },
    { id: "tan", name: "Tan" },
    { id: "green", name: "Green" },
    { id: "blue", name: "Blue" },
    { id: "slate", name: "Slate" },
    { id: "purpleheart", name: "Purpleheart" },
    { id: "ebony", name: "Ebony & Maple" },
    { id: "rosewood", name: "Rosewood" },
];

// The CSS variables every board block defines.
export const BOARD_VARS = [
    "--square-light",
    "--square-dark",
    "--board-highlight", // last move, selection, drop target, the Y hint arrow
    "--board-ink", // legal-move dots and capture rings
    "--frame",
    "--frame-inlay",
    "--frame-edge",
] as const;

export const DEFAULT_BOARD: BoardId = "walnut";

// ---- Piece sets (only licences that allow commercial use without copyleft or share-alike) ----

export type PieceSetId = "classic" | "chessnut" | "celtic" | "fantasy" | "spatial" | "totoy";

export type PieceSet = {
    id: PieceSetId;
    name: string;
    author: string;
    licence: string; // as shown in the credit line, e.g. "CC BY 4.0"
    licenceUrl: string;
    source: string; // where the files came from
};

export const PIECE_SETS: readonly PieceSet[] = [
    {
        id: "classic",
        name: "Classic",
        author: "Colin M.L. Burnett",
        licence: "BSD",
        licenceUrl: "https://commons.wikimedia.org/wiki/Template:BSD",
        source: "https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces",
    },
    {
        id: "chessnut",
        name: "Chessnut",
        author: "Alexis Luengas",
        licence: "Apache 2.0",
        licenceUrl: "https://github.com/LexLuengas/chessnut-pieces/blob/master/LICENSE.txt",
        source: "https://github.com/LexLuengas/chessnut-pieces",
    },
    {
        id: "celtic",
        name: "Celtic",
        author: "Maurizio Monge",
        licence: "MIT",
        licenceUrl: "https://github.com/maurimo/chess-art/blob/master/LICENSE",
        source: "https://github.com/maurimo/chess-art",
    },
    {
        id: "fantasy",
        name: "Fantasy",
        author: "Maurizio Monge",
        licence: "MIT",
        licenceUrl: "https://github.com/maurimo/chess-art/blob/master/LICENSE",
        source: "https://github.com/maurimo/chess-art",
    },
    {
        id: "spatial",
        name: "Spatial",
        author: "Maurizio Monge",
        licence: "MIT",
        licenceUrl: "https://github.com/maurimo/chess-art/blob/master/LICENSE",
        source: "https://github.com/maurimo/chess-art",
    },
    {
        id: "totoy",
        name: "Totoy",
        author: "Kosal Sen",
        licence: "CC BY 4.0",
        licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
        source: "https://github.com/lichess-org/lila/tree/master/public/piece/totoy",
    },
];

// File names in apps/web/public/pieces/<id>/ (<key>.svg) and the CSS variables
// (--piece-<key>) in app/pieces.css. Same keys as react-chessboard's piece map.
export const PIECE_KEYS = [
    "wK",
    "wQ",
    "wR",
    "wB",
    "wN",
    "wP",
    "bK",
    "bQ",
    "bR",
    "bB",
    "bN",
    "bP",
] as const;
export type PieceKey = (typeof PIECE_KEYS)[number];

export const DEFAULT_PIECES: PieceSetId = "classic";

// ---- Storage ----

export const MODE_STORAGE_KEY = "chesshouse.theme";
export const BOARD_STORAGE_KEY = "chesshouse.board";
export const PIECES_STORAGE_KEY = "chesshouse.pieces";

// Saved values from the old five site themes: [mode, board to keep if none is saved yet].
export const LEGACY_THEMES: Record<string, [ResolvedMode, BoardId | null]> = {
    forest: ["dark", null],
    tournament: ["light", null],
    purpleheart: ["dark", "purpleheart"],
    ebony: ["dark", "ebony"],
    rosewood: ["dark", "rosewood"],
};

export const isMode = (v: unknown): v is Mode => MODES.some((m) => m.id === v);
export const isBoardId = (v: unknown): v is BoardId => BOARDS.some((b) => b.id === v);
export const isPieceSetId = (v: unknown): v is PieceSetId => PIECE_SETS.some((p) => p.id === v);

// Runs inline in <head> before first paint (app/layout.tsx), so nothing ever flashes. Plain
// ES5, no imports: it's stringified. It migrates the old theme values, resolves System with
// matchMedia, sets the three attributes and the browser's theme colour (the <meta> tag comes
// before this script in <head>). Only known ids are applied.
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,s=localStorage;var m=s.getItem(${JSON.stringify(
    MODE_STORAGE_KEY,
)}),b=s.getItem(${JSON.stringify(BOARD_STORAGE_KEY)}),p=s.getItem(${JSON.stringify(
    PIECES_STORAGE_KEY,
)});var legacy=${JSON.stringify(LEGACY_THEMES)};if(m&&Object.prototype.hasOwnProperty.call(legacy,m)){var x=legacy[m];m=x[0];s.setItem(${JSON.stringify(
    MODE_STORAGE_KEY,
)},m);if(x[1]&&!b){b=x[1];s.setItem(${JSON.stringify(BOARD_STORAGE_KEY)},b);}}if(${JSON.stringify(
    MODES.map((x) => x.id),
)}.indexOf(m)<0)m=${JSON.stringify(DEFAULT_MODE)};var r=m==="system"?(window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):m;if(r==="light")d.dataset.theme="light";var c=document.querySelector('meta[name="theme-color"]');if(c)c.setAttribute("content",${JSON.stringify(MODE_BACKGROUND)}[r]);if(b&&b!==${JSON.stringify(
    DEFAULT_BOARD,
)}&&${JSON.stringify(BOARDS.map((x) => x.id))}.indexOf(b)>-1)d.dataset.board=b;if(p&&p!==${JSON.stringify(
    DEFAULT_PIECES,
)}&&${JSON.stringify(PIECE_SETS.map((x) => x.id))}.indexOf(p)>-1)d.dataset.pieces=p;}catch(e){}})();`;
