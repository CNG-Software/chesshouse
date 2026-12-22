// THE module that knows about the native iOS app (apps/ios, a Capacitor shell that loads the
// live site). Capacitor injects window.Capacitor into the page inside the app; in a browser it
// is absent and everything here does nothing. Plugins are called through
// window.Capacitor.Plugins, so the web app imports no @capacitor/* package.
"use client";

import { useEffect } from "react";
import { SPLASH_MS } from "@/lib/native-boot";
import { useResolvedMode } from "@/lib/theme";

type CapacitorGlobal = {
    isNativePlatform?: () => boolean;
    Plugins?: {
        StatusBar?: { setStyle?: (options: { style: "DARK" | "LIGHT" }) => Promise<void> };
    };
};

function capacitor(): CapacitorGlobal | undefined {
    if (typeof window === "undefined") return undefined;
    return (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
}

// True inside the iOS app. Call it in effects or event handlers, not during render: the
// server and the first client render can't know.
export function isNativeApp(): boolean {
    return capacitor()?.isNativePlatform?.() === true;
}

// Keeps the status bar's text readable over the header: light text in Dark mode, dark text in
// Light mode (Capacitor's "DARK" style means light text, for dark backgrounds).
export function useNativeStatusBar(): void {
    const mode = useResolvedMode();
    useEffect(() => {
        if (!isNativeApp()) return;
        const apply = () =>
            void capacitor()
                ?.Plugins?.StatusBar?.setStyle?.({ style: mode === "dark" ? "DARK" : "LIGHT" })
                .catch(() => {});
        // Over the launch splash (always dark, lib/native-boot.ts) the text stays light until
        // the splash is gone.
        if (!document.documentElement.hasAttribute("data-splash")) return apply();
        const t = window.setTimeout(apply, SPLASH_MS);
        return () => window.clearTimeout(t);
    }, [mode]);
}
