import type { Metadata } from "next";
import Link from "next/link";
import { GameViewer } from "@/components/games/game-viewer";
import { CHESSCOM_GAMES } from "@/lib/chesscom";

export const metadata: Metadata = {
    title: "Your game",
    description: "One of your Chess.com games, move by move, with its opening and the best moves.",
    robots: { index: false },
};

// Static like every page: which game (?id=) and the game itself are only known in the browser.
export default function GamePage() {
    return (
        <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:pt-6">
            {CHESSCOM_GAMES ? (
                <GameViewer />
            ) : (
                <>
                    <h1 className="font-display text-5xl sm:text-6xl">Your game</h1>
                    <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">
                        Reading your games isn&apos;t available yet.{" "}
                        <Link
                            href="/openings"
                            className="text-primary underline-offset-4 hover:underline"
                        >
                            Browse openings
                        </Link>
                    </p>
                </>
            )}
        </main>
    );
}
