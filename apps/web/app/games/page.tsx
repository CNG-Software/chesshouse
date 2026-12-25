import type { Metadata } from "next";
import { YourGames } from "@/components/games/your-games";
import { CHESSCOM_GAMES } from "@/lib/chesscom";

export const metadata: Metadata = {
    title: "Your games",
    description: "Your Chess.com games, their openings and the best moves.",
    robots: { index: false },
};

// Static like every page: the link and the games are only known in the browser.
export default function YourGamesPage() {
    return (
        <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:pt-10">
            <h1 className="font-display text-5xl sm:text-6xl">Your games</h1>
            {CHESSCOM_GAMES ? (
                <YourGames />
            ) : (
                <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">
                    Reading your games isn&apos;t available yet.
                </p>
            )}
        </main>
    );
}
