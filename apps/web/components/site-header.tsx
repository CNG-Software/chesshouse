"use client";

// The top bar. From sm up it holds the section links; on phones those move to the
// bottom tab bar (bottom-nav.tsx) and the top bar keeps the wordmark, sound, theme and account.
// On phones the bar is a glass strip (the glass utility) with only its bottom hairline.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountButton } from "@/components/account-button";
import { SoundToggle } from "@/components/sound-toggle";
import { ThemePicker } from "@/components/theme-picker";
import { Wordmark } from "@/components/wordmark";
import { NAV, isActive } from "@/lib/nav";
import { dueKeys, duePuzzles, useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export function SiteHeader() {
    const pathname = usePathname();
    const progress = useProgress();
    const now = useNow();
    const due = now ? dueKeys(progress, now).length + duePuzzles(progress, now).length : 0;

    return (
        <header
            data-app-chrome
            className="sticky top-0 z-40 border-b border-border bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur max-sm:glass max-sm:border-x-0! max-sm:border-t-0! max-sm:shadow-none!"
        >
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-4">
                <Wordmark />
                <div className="flex items-center gap-0.5 text-sm sm:gap-1">
                    <nav aria-label="Sections" className="hidden items-center gap-1 sm:flex">
                        {NAV.map(({ href, label }) => {
                            const active = isActive(pathname, href);
                            return (
                                <Link
                                    key={href}
                                    href={href}
                                    aria-current={active ? "page" : undefined}
                                    className={cn(
                                        "relative rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground",
                                        active && "bg-secondary text-foreground",
                                    )}
                                >
                                    {label}
                                    {href === "/review" && due > 0 && (
                                        <span
                                            className="ml-1.5 inline-grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-semibold tabular-nums text-primary-foreground"
                                            aria-hidden
                                        >
                                            {due}
                                        </span>
                                    )}
                                    {href === "/review" && due > 0 && (
                                        <span className="sr-only">, {due} due</span>
                                    )}
                                </Link>
                            );
                        })}
                    </nav>
                    <span className="flex items-center sm:ml-1">
                        <SoundToggle />
                        <ThemePicker />
                        <AccountButton />
                    </span>
                </div>
            </div>
        </header>
    );
}
