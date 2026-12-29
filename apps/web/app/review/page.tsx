import type { Metadata } from "next";
import { puzzleSets } from "@/components/puzzles/puzzle-sets";
import { ReviewView } from "@/components/review/review-view";
import { lineNames } from "@/lib/summaries";

export const metadata: Metadata = { title: "Review" };

export default function ReviewPage() {
    return (
        <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:pt-10">
            <ReviewView names={lineNames()} puzzles={puzzleSets()} />
        </main>
    );
}
