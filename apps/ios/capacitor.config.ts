/// <reference types="@capacitor/status-bar" />

import type { CapacitorConfig } from "@capacitor/cli";

// The app is a full-screen shell around the live site, so a deploy updates it. Links to other
// sites open in Safari (Capacitor's default for hosts that aren't the app's own).
const config: CapacitorConfig = {
    appId: "com.cngsoftware.chesshouse",
    appName: "Chesshouse",
    // Holds only the page shown when the site can't be reached (server.errorPath).
    webDir: "www",
    backgroundColor: "#171310",
    server: {
        url: "https://chesshouse.cngsoftware.com",
        errorPath: "index.html",
    },
    ios: {
        contentInset: "never",
        backgroundColor: "#171310",
        // Pairs with WKAppBoundDomains in Info.plist, which lets the site's service worker run.
        limitsNavigationsToAppBoundDomains: true,
    },
    plugins: {
        // Light text until the site sets the style for its theme (apps/web/lib/native.ts). The
        // bar overlays the page, which pads itself with the safe-area insets.
        StatusBar: {
            style: "DARK",
            overlaysWebView: true,
        },
    },
};

export default config;
