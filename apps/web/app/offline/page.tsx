import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Offline", robots: { index: false } };

// The service worker (public/sw.js) serves this page for any navigation it can't answer
// offline. Plain <a> links, not <Link>: offline, a client-side navigation would need an RSC
// payload, while a full navigation is answered from the cache.
export default function OfflinePage() {
    return (
        <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:pt-10">
            <section className="mt-8 max-w-xl border-l-2 border-primary pl-6">
                <WifiOff className="size-8 text-primary" aria-hidden />
                <h1 className="mt-3 font-display text-4xl">You&apos;re offline</h1>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                    This page isn&apos;t saved for offline use yet. Lessons you&apos;ve opened and
                    your starred openings work offline.
                </p>
                <div className="mt-6 flex flex-wrap gap-2">
                    <Button asChild>
                        <a href="/review">Go to Review</a>
                    </Button>
                    <Button asChild variant="ghost">
                        <a href="/openings?mine=1">My openings</a>
                    </Button>
                </div>
            </section>
        </main>
    );
}
