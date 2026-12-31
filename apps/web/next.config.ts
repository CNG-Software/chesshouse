import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

// The product version (the root VERSION file, shared with the iPhone app), inlined at build for
// the Board and theme dialog. turbo.json lists VERSION as a global dependency, so a bump rebuilds.
const version = readFileSync(join(__dirname, "../../VERSION"), "utf8").trim();

const nextConfig: NextConfig = {
    env: { NEXT_PUBLIC_APP_VERSION: version },
    // The packages ship TypeScript source.
    transpilePackages: ["@chesshouse/shared", "@chesshouse/openings", "@chesshouse/scan"],
    // Explore became Analysis (v1.08).
    async redirects() {
        return [{ source: "/explore", destination: "/analysis", permanent: true }];
    },
    async headers() {
        return [
            {
                source: "/(.*)",
                headers: [
                    { key: "X-Content-Type-Options", value: "nosniff" },
                    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
                    {
                        key: "Strict-Transport-Security",
                        value: "max-age=63072000; includeSubDomains; preload",
                    },
                ],
            },
            {
                // The service worker must never be served stale (public/sw.js).
                source: "/sw.js",
                headers: [
                    { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
                    { key: "Content-Type", value: "application/javascript; charset=utf-8" },
                ],
            },
        ];
    },
};

export default nextConfig;
