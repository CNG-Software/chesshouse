import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { puzzleSets } from "@/components/puzzles/puzzle-sets";
import { ReviewPuzzles } from "@/components/puzzles/review-puzzles";

export const metadata: Metadata = { title: "Review puzzles" };

// Which puzzles are due, and which openings are starred, is only known in the browser, so the
// page ships the ids and fetches the puzzles it needs.
export default function ReviewPuzzlesPage() {
    return (
        <main className="mx-auto max-w-6xl px-4 pb-8 pt-2 sm:pt-6">
            <Link
                href="/review"
                className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:min-h-0"
            >
                <ChevronLeft className="size-4" aria-hidden /> Review
            </Link>
            <ReviewPuzzles sets={puzzleSets()} />
        </main>
    );
}
