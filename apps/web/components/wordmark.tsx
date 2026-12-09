import Link from "next/link";
import { ChessKnight } from "lucide-react";
import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
    return (
        <Link
            href="/"
            className={cn("group inline-flex items-center gap-2 text-cream", className)}
            aria-label="Chesshouse home"
        >
            <span className="grid size-8 place-items-center rounded-md bg-brass/15 ring-1 ring-brass/40">
                <ChessKnight
                    className="size-5 text-brass transition-transform duration-300 group-hover:-rotate-12 motion-reduce:transition-none"
                    aria-hidden
                />
            </span>
            <span className="font-display text-2xl font-semibold tracking-wide">Chesshouse</span>
        </Link>
    );
}
