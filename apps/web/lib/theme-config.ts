// Theme list and the pre-paint boot script. No React here, so server components (the root
// layout) can import it. Runtime switching and hooks live in lib/theme.ts.
// Adding a theme = a [data-theme] block in app/globals.css + an entry here; check-themes
// verifies both, plus contrast.

export type ThemeId = "forest" | "purpleheart" | "tournament" | "ebony" | "rosewood";

export type Theme = {
    id: ThemeId;
    name: string;
    // For the picker's mini board, and <meta name="theme-color">. Plain hex, so they work
    // outside CSS (meta tags, SVG). Keep in step with the CSS block; they're only a preview.
    swatch: { light: string; dark: string; accent: string; background: string };
};

export const THEMES: readonly Theme[] = [
    {
        id: "forest",
        name: "Forest",
        swatch: { light: "#e9ddc0", dark: "#94683f", accent: "#d6ae6b", background: "#173226" },
    },
    {
        id: "purpleheart",
        name: "Purpleheart",
        swatch: { light: "#ebd9ae", dark: "#803e62", accent: "#deb459", background: "#240d1b" },
    },
    {
        id: "tournament",
        name: "Tournament (light)",
        swatch: { light: "#ecd8b0", dark: "#a87a52", accent: "#8a531c", background: "#fcfaf6" },
    },
    {
        id: "ebony",
        name: "Ebony & Maple",
        swatch: { light: "#ecdcb6", dark: "#6e5a4c", accent: "#d3d8e0", background: "#141518" },
    },
    {
        id: "rosewood",
        name: "Rosewood",
        swatch: { light: "#efdfc4", dark: "#8c4a3c", accent: "#e09a63", background: "#25110d" },
    },
];

export const DEFAULT_THEME: ThemeId = "forest";
export const THEME_STORAGE_KEY = "chesshouse.theme";

export function isThemeId(v: unknown): v is ThemeId {
    return THEMES.some((t) => t.id === v);
}

// Runs inline in <head> before first paint (app/layout.tsx), so the page never flashes the
// default theme. Plain ES5, no imports: it's stringified. Only known ids are applied.
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
    THEME_STORAGE_KEY,
)});var ok=${JSON.stringify(THEMES.map((t) => t.id))};if(t&&t!==${JSON.stringify(
    DEFAULT_THEME,
)}&&ok.indexOf(t)>-1)document.documentElement.dataset.theme=t;}catch(e){}})();`;
