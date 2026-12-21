// The ONE place the app talks to its service worker (public/sw.js) and to the browser's install
// prompt (docs/decisions/infra-tooling.md). Listeners attach at module load, so an install
// prompt that fires before any component mounts is still caught.
import { useSyncExternalStore } from "react";
import { isNativeApp } from "@/lib/native";

// The worker's only message. It fetches /data/openings/<slug> itself and saves the opening's
// page and every line's learn and drill pages, plus the assets they reference.
export type SwMessage = { type: "cache-openings"; slugs: string[] };

// Chrome's install prompt event (not in the DOM typings).
type InstallPromptEvent = Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallState = {
    canInstall: boolean; // the browser offered an install prompt we can show
    iosTip: boolean; // iPhone/iPad Safari, not yet on the home screen: show the manual tip
    installed: boolean; // running as the installed app, or just installed
};

const SERVER_STATE: InstallState = { canInstall: false, iosTip: false, installed: false };

let deferred: InstallPromptEvent | null = null;
let justInstalled = false;
let state: InstallState = SERVER_STATE;
const listeners = new Set<() => void>();

function compute(): InstallState {
    // Inside the iOS app (apps/ios) the site is already an app: no install option or tip.
    if (isNativeApp()) return { canInstall: false, iosTip: false, installed: true };
    const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const installed = standalone || justInstalled;
    // iPadOS reports itself as a Mac; touch points tell them apart.
    const ios =
        /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return { canInstall: !installed && deferred !== null, iosTip: ios && !installed, installed };
}

function refresh() {
    const next = compute();
    if (
        next.canInstall === state.canInstall &&
        next.iosTip === state.iosTip &&
        next.installed === state.installed
    )
        return;
    state = next;
    for (const l of listeners) l();
}

if (typeof window !== "undefined") {
    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault(); // no mini-infobar: the dialog offers it instead
        deferred = e as InstallPromptEvent;
        refresh();
    });
    window.addEventListener("appinstalled", () => {
        deferred = null;
        justInstalled = true;
        refresh();
    });
    state = compute();
}

// Production only: in dev, a worker would serve stale pages while editing. A worker left
// behind by `pnpm start` on the same origin is removed, for the same reason.
export function registerServiceWorker(): void {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") {
        void navigator.serviceWorker
            .getRegistrations()
            .then((regs) => regs.forEach((r) => void r.unregister()));
        return;
    }
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    // A new worker version wipes the old caches on activate: save the starred openings again.
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (lastSlugs.length) cacheOpenings(lastSlugs);
    });
}

let lastSlugs: string[] = [];

// Ask the worker to save these openings for offline use. Safe to call repeatedly: the worker
// skips what it already has. Waits for the worker to be active on a first visit.
export function cacheOpenings(slugs: string[]): void {
    lastSlugs = slugs;
    if (!slugs.length || !("serviceWorker" in navigator)) return;
    const message: SwMessage = { type: "cache-openings", slugs };
    void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage(message));
}

export async function install(): Promise<void> {
    const e = deferred;
    if (!e) return;
    deferred = null; // a prompt can be shown only once
    await e.prompt();
    refresh();
}

// The install options for the Board and theme dialog. Empty on the server and the first render.
export function useInstall(): InstallState & { install: () => Promise<void> } {
    const s = useSyncExternalStore(
        (l) => {
            listeners.add(l);
            return () => listeners.delete(l);
        },
        () => state,
        () => SERVER_STATE,
    );
    return { ...s, install };
}
