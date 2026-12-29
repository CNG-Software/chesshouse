"use client";

// Phones only: the sections as a floating glass capsule at the bottom of the screen,
// where thumbs reach. From sm up the same links sit in the header. The capsule is 3.5rem tall
// and sits --tabbar-offset above the bottom edge (into the home-indicator inset); the body
// keeps room for it (--bottom-nav in globals.css).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV, isActive } from "@/lib/nav";
import { dueKeys, duePuzzles, useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export function BottomNav() {
    const pathname = usePathname();
    const progress = useProgress();
    const now = useNow();
    const due = now ? dueKeys(progress, now).length + duePuzzles(progress, now).length : 0;

    return (
        <nav
            data-app-chrome
            aria-label="Sections"
            className="glass-float fixed inset-x-4 bottom-[var(--tabbar-offset)] z-40 mx-auto h-14 max-w-md rounded-full sm:hidden"
        >
            <div className="grid h-14 auto-cols-fr grid-flow-col">
                {NAV.map(({ href, label, icon: Icon }) => {
                    const active = isActive(pathname, href);
                    return (
                        <Link
                            key={href}
                            href={href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                                "press flex flex-col items-center justify-center gap-0.5 rounded-full text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                active
                                    ? "font-medium text-foreground"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            <span
                                className={cn(
                                    "relative grid h-8 w-14 place-items-center rounded-full transition-colors",
                                    active && "bg-primary/15 text-primary",
                                )}
                            >
                                <Icon aria-hidden className="size-5" />
                                {href === "/review" && due > 0 && (
                                    <span
                                        className="absolute -top-0.5 right-1 inline-grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-semibold tabular-nums text-primary-foreground"
                                        aria-hidden
                                    >
                                        {due}
                                    </span>
                                )}
                            </span>
                            {label}
                            {href === "/review" && due > 0 && (
                                <span className="sr-only">, {due} due</span>
                            )}
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
}
