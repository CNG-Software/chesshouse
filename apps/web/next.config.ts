import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    // packages/shared ships TypeScript source.
    transpilePackages: ["@chesshouse/shared"],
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
        ];
    },
};

export default nextConfig;
