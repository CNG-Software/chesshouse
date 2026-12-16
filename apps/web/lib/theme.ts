// The ONE place appearance, board and piece set are changed or read at runtime
// (docs/decisions/design-system-ui.md). The lists, storage keys and the pre-paint boot script
// are in lib/theme-config.ts. At runtime the source of truth is the <html> attributes the boot
// script set (data-theme, data-board, data-pieces), plus the saved mode, since "system" is not
// an attribute.
import { useSyncExternalStore } from "react";

import {
    BOARD_STORAGE_KEY,
    DEFAULT_BOARD,
    DEFAULT_MODE,
    DEFAULT_PIECES,
    LEGACY_THEMES,
    MODE_BACKGROUND,
    MODE_STORAGE_KEY,
    PIECES_STORAGE_KEY,
    isBoardId,
    isMode,
    isPieceSetId,
    type BoardId,
    type Mode,
    type PieceSetId,
    type ResolvedMode,
} from "@/lib/theme-config";

export {
    BOARDS,
    DEFAULT_BOARD,
    DEFAULT_MODE,
    DEFAULT_PIECES,
    MODES,
    MODE_BACKGROUND,
    PIECE_KEYS,
    PIECE_SETS,
    isBoardId,
    isMode,
    isPieceSetId,
    type BoardId,
    type Mode,
    type PieceKey,
    type PieceSet,
    type PieceSetId,
    type ResolvedMode,
} from "@/lib/theme-config";

// What the server and the first client render assume (the hydration rule).
const DEFAULT_RESOLVED: ResolvedMode = DEFAULT_MODE === "light" ? "light" : "dark";
const LIGHT_QUERY = "(prefers-color-scheme: light)";

const listeners = new Set<() => void>();
const notify = () => {
    for (const l of listeners) l();
};

// ---- Reading ----

let savedMode: Mode | null = null; // read once from storage, then kept here

function readMode(): Mode {
    if (savedMode) return savedMode;
    let m: string | null = null;
    try {
        m = localStorage.getItem(MODE_STORAGE_KEY);
    } catch {
        // Storage blocked: fall back to the default.
    }
    // The boot script has already migrated old theme ids; this is only a safety net.
    const legacy = m && Object.hasOwn(LEGACY_THEMES, m) ? LEGACY_THEMES[m] : undefined;
    savedMode = legacy ? legacy[0] : isMode(m) ? m : DEFAULT_MODE;
    return savedMode;
}

const systemMode = (): ResolvedMode => (window.matchMedia(LIGHT_QUERY).matches ? "light" : "dark");
const resolveMode = (m: Mode): ResolvedMode => (m === "system" ? systemMode() : m);

const currentResolved = (): ResolvedMode =>
    document.documentElement.dataset.theme === "light" ? "light" : "dark";

function currentBoard(): BoardId {
    const b = document.documentElement.dataset.board;
    return isBoardId(b) ? b : DEFAULT_BOARD;
}

function currentPieces(): PieceSetId {
    const p = document.documentElement.dataset.pieces;
    return isPieceSetId(p) ? p : DEFAULT_PIECES;
}

// ---- Applying ----

function syncMetaColor(): void {
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute("content", MODE_BACKGROUND[currentResolved()]);
}

function applyMode(m: Mode): void {
    savedMode = m;
    const root = document.documentElement;
    if (resolveMode(m) === "light") root.dataset.theme = "light";
    else delete root.dataset.theme;
    syncMetaColor();
    notify();
}

function applyBoard(id: BoardId): void {
    const root = document.documentElement;
    if (id === DEFAULT_BOARD) delete root.dataset.board;
    else root.dataset.board = id;
    notify();
}

function applyPieces(id: PieceSetId): void {
    const root = document.documentElement;
    if (id === DEFAULT_PIECES) delete root.dataset.pieces;
    else root.dataset.pieces = id;
    notify();
}

function save(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Storage blocked: the choice still applies for this visit.
    }
}

export function setMode(mode: Mode): void {
    if (!isMode(mode)) return;
    save(MODE_STORAGE_KEY, mode);
    applyMode(mode);
}

export function setBoard(id: BoardId): void {
    if (!isBoardId(id)) return;
    save(BOARD_STORAGE_KEY, id);
    applyBoard(id);
}

export function setPieces(id: PieceSetId): void {
    if (!isPieceSetId(id)) return;
    save(PIECES_STORAGE_KEY, id);
    applyPieces(id);
}

// ---- Window listeners. Attached once, when this module first loads in the browser (the
// header's picker imports it on every page), so System mode, other tabs and the browser's
// theme colour stay right even when no hook is mounted. ----

function onStorage(e: StorageEvent): void {
    // Another tab changed a choice (key null = storage cleared).
    if (e.key === null || e.key === MODE_STORAGE_KEY) {
        applyMode(isMode(e.newValue) ? e.newValue : DEFAULT_MODE);
    }
    if (e.key === null || e.key === BOARD_STORAGE_KEY) {
        applyBoard(isBoardId(e.newValue) ? e.newValue : DEFAULT_BOARD);
    }
    if (e.key === null || e.key === PIECES_STORAGE_KEY) {
        applyPieces(isPieceSetId(e.newValue) ? e.newValue : DEFAULT_PIECES);
    }
}

function onSystemChange(): void {
    if (readMode() === "system") applyMode("system");
}

if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
    window.matchMedia(LIGHT_QUERY).addEventListener("change", onSystemChange);
    syncMetaColor();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

// ---- Hooks. The server and the first client render see the defaults; the real values are
// already on <html> from the boot script, and the hooks catch up after hydration. ----

// The chosen mode, including "system".
export function useMode(): Mode {
    return useSyncExternalStore(subscribe, readMode, () => DEFAULT_MODE);
}

// The mode actually showing: "system" resolved to light or dark.
export function useResolvedMode(): ResolvedMode {
    return useSyncExternalStore(subscribe, currentResolved, () => DEFAULT_RESOLVED);
}

export function useBoard(): BoardId {
    return useSyncExternalStore(subscribe, currentBoard, () => DEFAULT_BOARD);
}

export function usePieces(): PieceSetId {
    return useSyncExternalStore(subscribe, currentPieces, () => DEFAULT_PIECES);
}

// A CSS colour resolved for the current mode and board, for places CSS variables don't reach
// (SVG presentation attributes such as the board's arrows). Null until mounted.
export function useThemeColor(cssVar: `--${string}`): string | null {
    return useSyncExternalStore(
        subscribe,
        () => resolveColor(cssVar),
        () => null,
    );
}

const resolvedColors = new Map<string, string>();
function resolveColor(cssVar: string): string {
    const key = `${currentResolved()}|${currentBoard()}|${cssVar}`;
    let value = resolvedColors.get(key);
    if (!value) {
        const probe = document.createElement("span");
        probe.style.color = `var(${cssVar})`;
        probe.style.display = "none";
        document.body.appendChild(probe);
        value = getComputedStyle(probe).color;
        probe.remove();
        resolvedColors.set(key, value);
    }
    return value;
}
