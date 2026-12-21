"use client";

// The board only renders in the browser (react-chessboard measures the DOM). This wrapper
// keeps a square, framed placeholder in its place during server render, so nothing jumps.
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";

export const LazyBoard = dynamic(() => import("./board").then((m) => m.Board), {
    ssr: false,
    loading: () => <div className="aspect-square w-full animate-pulse rounded bg-muted" />,
});

// The frame every board sits in (shadow-board, built from the chosen board's --frame vars).
export function BoardFrame({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <div data-board-frame className={cn("w-full rounded-[4px] shadow-board", className)}>
            <div className="aspect-square w-full">{children}</div>
        </div>
    );
}
