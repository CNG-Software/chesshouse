import Link from "next/link";
import { ChessKnight } from "lucide-react";
import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
    return (
        <Link
            href="/"
            className={cn("group inline-flex items-center gap-2 text-foreground", className)}
            aria-label="Chesshouse home"
        >
            <span className="grid size-8 place-items-center rounded-md bg-primary/15 ring-1 ring-primary/40">
                <ChessKnight
                    className="size-5 text-primary transition-transform duration-300 group-hover:-rotate-12 motion-reduce:transition-none"
                    aria-hidden
                />
            </span>
            <span className="hidden font-display text-2xl sm:inline">Chesshouse</span>
        </Link>
    );
}
