"use client";

// The board only renders in the browser (react-chessboard measures the DOM). This wrapper
// keeps a square, framed placeholder in its place during server render, so nothing jumps.
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";

export const LazyBoard = dynamic(() => import("./board").then((m) => m.Board), {
    ssr: false,
    loading: () => <div className="aspect-square w-full animate-pulse rounded bg-card/60" />,
});

// The wooden frame every board sits in (colours from the theme).
export function BoardFrame({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <div className={cn("w-full rounded-[4px] shadow-board", className)}>
            <div className="aspect-square w-full">{children}</div>
        </div>
    );
}
