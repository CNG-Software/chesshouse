import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Inter } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const cormorant = Cormorant_Garamond({
    subsets: ["latin"],
    weight: ["500", "600", "700"],
    variable: "--font-cormorant",
});

export const metadata: Metadata = {
    title: "Chesshouse",
    description: "Head-to-head chess. Two players, one announced prize, winner takes it.",
};

export const viewport: Viewport = {
    themeColor: "#173226",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" className={`${inter.variable} ${cormorant.variable}`}>
            <body className="min-h-dvh">
                <TooltipProvider>
                    <SiteHeader />
                    {children}
                    <Toaster position="bottom-center" />
                </TooltipProvider>
            </body>
        </html>
    );
}
