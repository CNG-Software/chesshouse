"use client";

// Header account control. Guests see "Sign in"; signed-in learners see their initial, with a
// menu saying where progress is saved and a sign-out. Renders nothing when accounts are off.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut, useAccount } from "@/lib/account";

export function AccountButton() {
    const account = useAccount();
    const pathname = usePathname();

    if (account.status === "disabled") return null;
    if (account.status === "loading") return <span className="size-8" aria-hidden />;
    if (account.status === "guest") {
        return (
            <Button asChild variant="ghost" size="sm" className="px-2 max-sm:size-11">
                <Link href={`/sign-in?next=${encodeURIComponent(pathname)}`}>
                    <UserRound aria-hidden className="sm:hidden" />
                    <span className="sr-only sm:not-sr-only">Sign in</span>
                </Link>
            </Button>
        );
    }

    const initial = (account.email[0] ?? "?").toUpperCase();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    className="max-sm:size-11"
                    aria-label={`Account: ${account.email}`}
                    title={account.email}
                >
                    <span className="grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                        {initial}
                    </span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="font-normal">
                    <span className="block text-muted-foreground">Signed in as</span>
                    <span className="block truncate">{account.email}</span>
                </DropdownMenuLabel>
                <p className="px-2 pb-2 text-xs text-muted-foreground">
                    Your progress is saved to your account and follows you to any device.
                </p>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void signOut()}>Sign out</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
