"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountButton } from "@/components/account-button";
import { SoundToggle } from "@/components/sound-toggle";
import { ThemePicker } from "@/components/theme-picker";
import { Wordmark } from "@/components/wordmark";
import { dueKeys, useProgress } from "@/lib/progress";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const NAV = [
    { href: "/openings", label: "Openings" },
    { href: "/review", label: "Review" },
    { href: "/explore", label: "Explore" },
];

export function SiteHeader() {
    const pathname = usePathname();
    const progress = useProgress();
    const now = useNow();
    const due = now ? dueKeys(progress, now).length : 0;

    return (
        <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-4">
                <Wordmark />
                <nav className="flex items-center gap-0.5 text-sm sm:gap-1">
                    {NAV.map(({ href, label }) => {
                        const active = pathname === href || pathname.startsWith(`${href}/`);
                        return (
                            <Link
                                key={href}
                                href={href}
                                aria-current={active ? "page" : undefined}
                                className={cn(
                                    "relative rounded-md px-2 py-1.5 text-muted-foreground transition-colors hover:text-foreground sm:px-3",
                                    active && "bg-card/70 text-foreground",
                                )}
                            >
                                {label}
                                {href === "/review" && due > 0 && (
                                    <span
                                        className="ml-1.5 inline-grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-semibold tabular-nums text-primary-foreground"
                                        aria-label={`${due} due`}
                                    >
                                        {due}
                                    </span>
                                )}
                            </Link>
                        );
                    })}
                    <span className="ml-1 flex items-center">
                        <SoundToggle />
                        <ThemePicker />
                        <AccountButton />
                    </span>
                </nav>
            </div>
        </header>
    );
}
