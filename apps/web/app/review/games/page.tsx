import type { Metadata } from "next";
import { YourGames } from "@/components/review/your-games";
import { CHESSCOM_GAMES } from "@/lib/chesscom";

export const metadata: Metadata = {
    title: "Your games",
    description: "Where your Chess.com games leave the lines you've learned.",
    robots: { index: false },
};

// Static like every page: the link and the games are only known in the browser.
export default function YourGamesPage() {
    return (
        <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:pt-10">
            <h1 className="font-display text-5xl sm:text-6xl">Your games</h1>
            <p className="mt-2 mb-8 text-muted-foreground">
                Where your recent games leave the lines you&apos;ve learned.
            </p>
            {CHESSCOM_GAMES ? (
                <YourGames />
            ) : (
                <p className="max-w-xl leading-relaxed text-muted-foreground">
                    Reading your games isn&apos;t available yet.
                </p>
            )}
        </main>
    );
}
