import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    // packages/shared and packages/openings ship TypeScript source.
    transpilePackages: ["@chesshouse/shared", "@chesshouse/openings"],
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
