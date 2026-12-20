import type { Metadata, Viewport } from "next";
import { Inter, Newsreader } from "next/font/google";
import { BottomNav } from "@/components/bottom-nav";
import { SiteHeader } from "@/components/site-header";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DEFAULT_MODE, MODE_BACKGROUND, THEME_BOOT_SCRIPT } from "@/lib/theme-config";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
// Newsreader: a text serif with optical sizes, so the same family works for big headings and
// for the move explanations people actually read.
const newsreader = Newsreader({
    subsets: ["latin"],
    axes: ["opsz"],
    style: ["normal", "italic"],
    variable: "--font-newsreader",
});

export const metadata: Metadata = {
    title: { default: "Chesshouse: chess openings, explained", template: "%s | Chesshouse" },
    description:
        "Learn modern chess openings one move at a time: guided walkthroughs that explain every move, then drills with spaced repetition.",
};

export const viewport: Viewport = {
    // The default mode's background; lib/theme.ts updates the tag when the mode changes.
    themeColor: MODE_BACKGROUND[DEFAULT_MODE === "light" ? "light" : "dark"],
    // Lets the page draw under the iPhone home indicator; the bottom tab bar pads itself with
    // env(safe-area-inset-bottom).
    viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        // suppressHydrationWarning: the boot script sets data-theme, data-board and data-pieces
        // before React hydrates.
        <html
            lang="en"
            className={`${inter.variable} ${newsreader.variable}`}
            suppressHydrationWarning
        >
            <head>
                {/* Sets the saved mode, board and pieces before first paint. */}
                <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
            </head>
            <body className="min-h-dvh">
                <TooltipProvider>
                    <SiteHeader />
                    {children}
                    <BottomNav />
                </TooltipProvider>
            </body>
        </html>
    );
}
