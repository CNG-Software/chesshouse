// The ONE place the site theme is changed or read at runtime (docs/decisions/design-system-ui.md).
// Each theme is a [data-theme="<id>"] block in app/globals.css (Forest is :root, no attribute);
// the list itself is in lib/theme-config.ts.
import { useSyncExternalStore } from "react";

import {
    DEFAULT_THEME,
    THEMES,
    THEME_STORAGE_KEY,
    isThemeId,
    type ThemeId,
} from "@/lib/theme-config";

export { DEFAULT_THEME, THEMES, isThemeId, type Theme, type ThemeId } from "@/lib/theme-config";

const listeners = new Set<() => void>();

function current(): ThemeId {
    const t = document.documentElement.dataset.theme;
    return isThemeId(t) ? t : DEFAULT_THEME;
}

function apply(id: ThemeId): void {
    const root = document.documentElement;
    if (id === DEFAULT_THEME) delete root.dataset.theme;
    else root.dataset.theme = id;
    const meta = document.querySelector('meta[name="theme-color"]');
    const theme = THEMES.find((t) => t.id === id);
    if (meta && theme) meta.setAttribute("content", theme.swatch.background);
    for (const l of listeners) l();
}

export function setTheme(id: ThemeId): void {
    if (!isThemeId(id)) return;
    try {
        localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
        // Storage blocked: the theme still applies for this visit.
    }
    apply(id);
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
        if (e.key !== THEME_STORAGE_KEY) return;
        apply(isThemeId(e.newValue) ? e.newValue : DEFAULT_THEME); // another tab changed it
    };
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

// The active theme. The server (and first client render) assume the default; the real value
// is already on <html> from the boot script, and the hook catches up after hydration.
export function useTheme(): ThemeId {
    return useSyncExternalStore(subscribe, current, () => DEFAULT_THEME);
}

// A CSS colour resolved for the active theme, for places CSS variables don't reach (SVG
// presentation attributes such as the board's arrows). Null until mounted.
export function useThemeColor(cssVar: `--${string}`): string | null {
    const theme = useTheme();
    return useSyncExternalStore(
        subscribe,
        () => resolve(cssVar, theme),
        () => null,
    );
}

const resolved = new Map<string, string>();
function resolve(cssVar: string, theme: ThemeId): string {
    const key = `${theme}|${cssVar}`;
    let value = resolved.get(key);
    if (!value) {
        const probe = document.createElement("span");
        probe.style.color = `var(${cssVar})`;
        probe.style.display = "none";
        document.body.appendChild(probe);
        value = getComputedStyle(probe).color;
        probe.remove();
        resolved.set(key, value);
    }
    return value;
}
