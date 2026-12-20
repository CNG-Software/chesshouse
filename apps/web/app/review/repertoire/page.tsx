import type { Metadata } from "next";
import { RepertoireDrill } from "@/components/review/repertoire-drill";

export const metadata: Metadata = { title: "Drill my repertoire" };

// Which openings are starred is only known in the browser, so the drill fetches their lessons.
export default function RepertoireDrillPage() {
    return (
        <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:pt-10">
            <RepertoireDrill />
        </main>
    );
}
