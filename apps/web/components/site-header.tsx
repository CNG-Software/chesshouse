"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Wordmark } from "@/components/wordmark";
import { getSocket } from "@/lib/game/socket";
import { useConnection } from "@/lib/game/use-connection";
import { cleanGuestName, setGuestName } from "@/lib/guest";
import { cn } from "@/lib/utils";

export function SiteHeader() {
    const pathname = usePathname();
    // The landing page is static marketing: no socket until the player heads to the tables.
    const live = pathname !== "/";

    return (
        <header className="sticky top-0 z-40 border-b border-border/60 bg-felt-deep/80 backdrop-blur">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
                <Wordmark />
                <nav className="flex items-center gap-2">
                    {live ? (
                        <GuestChip />
                    ) : (
                        <Button asChild size="sm">
                            <Link href="/lobby">Play now</Link>
                        </Button>
                    )}
                </nav>
            </div>
        </header>
    );
}

function GuestChip() {
    const { status, me } = useConnection();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState("");

    const label =
        status === "open" ? "Connected" : status === "connecting" ? "Connecting" : "Reconnecting";

    function save() {
        const name = cleanGuestName(draft);
        if (!name) {
            toast.error("Use 2-20 letters, numbers, spaces, _ or -");
            return;
        }
        setGuestName(name);
        getSocket().reconnect();
        setOpen(false);
        toast.success(`You're now ${name}`);
    }

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    setDraft(me?.name ?? "");
                    setOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1.5 text-sm shadow-card transition-colors hover:bg-card"
                aria-label={`${me?.name ?? "Guest"}, ${label}. Change name`}
            >
                <span
                    className={cn(
                        "size-2 rounded-full",
                        status === "open" ? "bg-emerald-400" : "animate-pulse bg-brass",
                    )}
                    title={label}
                />
                <span className="max-w-32 truncate">{me?.name ?? "Guest"}</span>
                <Pencil className="size-3.5 text-muted-foreground" aria-hidden />
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="font-display text-2xl">Your table name</DialogTitle>
                        <DialogDescription>
                            Shown to your opponent. Guests can change it any time. Changing it
                            withdraws a game you're waiting on.
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            save();
                        }}
                    >
                        <Input
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            maxLength={20}
                            autoFocus
                            aria-label="Display name"
                        />
                        <DialogFooter className="mt-4">
                            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit">Save</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}
