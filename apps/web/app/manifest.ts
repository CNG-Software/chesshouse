// The web app manifest, served at /manifest.webmanifest. The colours are the dark mode's
// background, so the splash screen matches the default appearance.
import type { MetadataRoute } from "next";
import { MODE_BACKGROUND } from "@/lib/theme-config";

export default function manifest(): MetadataRoute.Manifest {
    return {
        id: "/",
        name: "Chesshouse",
        short_name: "Chesshouse",
        description:
            "Learn modern chess openings one move at a time: guided walkthroughs that explain every move, then drills with spaced repetition.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: MODE_BACKGROUND.dark,
        theme_color: MODE_BACKGROUND.dark,
        icons: [
            { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
            {
                src: "/icons/maskable-512",
                sizes: "512x512",
                type: "image/png",
                purpose: "maskable",
            },
        ],
        shortcuts: [
            { name: "Review", url: "/review", description: "Lines due for review" },
            { name: "My repertoire", url: "/openings?mine=1", description: "Your openings" },
        ],
    };
}
