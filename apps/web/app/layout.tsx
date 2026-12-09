import type { Metadata, Viewport } from "next";
import { Inter, Newsreader } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DEFAULT_THEME, THEMES, THEME_BOOT_SCRIPT } from "@/lib/theme-config";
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
    // The default theme's colour; lib/theme.ts updates the tag when the theme changes.
    themeColor: THEMES.find((t) => t.id === DEFAULT_THEME)!.swatch.background,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        // suppressHydrationWarning: the boot script sets data-theme before React hydrates.
        <html
            lang="en"
            className={`${inter.variable} ${newsreader.variable}`}
            suppressHydrationWarning
        >
            <head>
                {/* Applies the saved theme before first paint, so it never flashes. */}
                <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
            </head>
            <body className="min-h-dvh">
                <TooltipProvider>
                    <SiteHeader />
                    {children}
                </TooltipProvider>
            </body>
        </html>
    );
}
