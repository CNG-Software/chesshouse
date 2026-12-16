import Link from "next/link";
import { ChessKing } from "lucide-react";
import { cn } from "@/lib/utils";

// The mark is a king. On hover it lifts rather than tilts: a tipped king means resignation.
export function Wordmark({ className }: { className?: string }) {
    return (
        <Link
            href="/"
            className={cn("group inline-flex items-center gap-2 text-foreground", className)}
            aria-label="Chesshouse home"
        >
            <span className="grid size-8 place-items-center rounded-md bg-primary/15 ring-1 ring-primary/40">
                <ChessKing
                    className="size-5 text-primary transition-transform duration-300 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                    aria-hidden
                />
            </span>
            <span className="hidden font-display text-2xl sm:inline">Chesshouse</span>
        </Link>
    );
}
