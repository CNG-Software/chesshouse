import type { Metadata, Viewport } from "next";
import { Inter, Newsreader } from "next/font/google";
import { BottomNav } from "@/components/bottom-nav";
import { PwaRegister } from "@/components/pwa-register";
import { SiteHeader } from "@/components/site-header";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SITE_OPEN_GRAPH } from "@/lib/share";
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
    // Share cards and canonical URLs need absolute URLs. Vercel sets this at build time to the
    // production domain (the custom domain once there is one); see .env.example.
    metadataBase: new URL(
        process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
            : `http://localhost:${process.env.PORT ?? 3000}`,
    ),
    applicationName: "Chesshouse",
    title: { default: "Chesshouse: chess openings, explained", template: "%s | Chesshouse" },
    description:
        "Learn modern chess openings one move at a time: guided walkthroughs that explain every move, then drills with spaced repetition.",
    // Installed on an iPhone home screen: full screen, with the status bar drawn over the page
    // (the header pads itself with env(safe-area-inset-top)).
    appleWebApp: { capable: true, title: "Chesshouse", statusBarStyle: "black-translucent" },
    // Next 16 emits only the standard mobile-web-app-capable; older iOS needs the Apple name.
    other: { "apple-mobile-web-app-capable": "yes" },
    // Pages without their own share metadata (the landing page, review) keep these and the
    // site card from app/opengraph-image.tsx. A page that sets openGraph goes through
    // lib/share.ts, which repeats them. Twitter falls back to the Open Graph title, description
    // and image.
    openGraph: { ...SITE_OPEN_GRAPH },
    twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
    // The default mode's background; lib/theme.ts updates the tag when the mode changes.
    themeColor: MODE_BACKGROUND[DEFAULT_MODE === "light" ? "light" : "dark"],
    // Lets the page draw under the iPhone home indicator; the floating tab bar sits
    // --tabbar-offset above the bottom edge (app/globals.css).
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
                    <PwaRegister />
                </TooltipProvider>
            </body>
        </html>
    );
}
