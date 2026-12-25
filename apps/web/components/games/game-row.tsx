"use client";

// One game in the list: a small board with the position that stands for it (thumbPly in
// lib/game-replay.ts: just after the game left our line, else its deepest named position, else
// the final one), turned to the learner's side, then the result, the opening and where the game
// left the line. The whole row is one link to the viewer.
//
// The boards are worked out in idle time, one game at a time and only for the rows on screen, and
// only as many moves are replayed as the position needs. An empty board holds the place until
// then, and stays when the game can't be replayed.
import { memo, useEffect, useState } from "react";
import Link from "next/link";
import { MiniBoard } from "@/components/board/mini-board";
import {
    gameHref,
    moveNo,
    resultWords,
    timeClassWord,
    whenPlayed,
    withRating,
} from "@/components/games/game-text";
import type { GameRecord } from "@/lib/chesscom";
import type { GameVerdict } from "@/lib/game-insights";
import { replay, thumbPly } from "@/lib/game-replay";
import { cn } from "@/lib/utils";

const EMPTY = "8/8/8/8/8/8/8/8";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

// Runs `fn` when the browser is idle (or soon, where requestIdleCallback is missing); returns a
// canceller.
export function idle(fn: (deadline?: IdleDeadline) => void): () => void {
    if (typeof window.requestIdleCallback === "function") {
        const h = window.requestIdleCallback(fn, { timeout: 1000 });
        return () => window.cancelIdleCallback(h);
    }
    const h = window.setTimeout(() => fn(), 30);
    return () => window.clearTimeout(h);
}

// The boards already worked out, by game id: the last THUMBS of them, so paging back is instant.
// `fen` is null when the game can't be replayed that far.
const THUMBS = 300;
const thumbs = new Map<string, { ply: number; fen: string | null }>();

function keepThumb(id: string, ply: number, fen: string | null) {
    thumbs.delete(id);
    thumbs.set(id, { ply, fen });
    if (thumbs.size > THUMBS) thumbs.delete(thumbs.keys().next().value!);
}

function positionAfter(sans: string[], ply: number): string | null {
    if (ply === 0) return START;
    try {
        return replay(sans.slice(0, ply))?.[ply - 1]?.fen ?? null;
    } catch {
        return null;
    }
}

// The position after `ply` moves, or null until it's known (`ply` null: which one isn't known).
function useThumb(g: GameRecord, ply: number | null): string | null {
    const [, setReady] = useState(0);
    const known = thumbs.get(g.id);
    useEffect(() => {
        if (ply === null || thumbs.get(g.id)?.ply === ply) return;
        return idle(() => {
            keepThumb(g.id, ply, positionAfter(g.sans, ply));
            setReady((n) => n + 1);
        });
    }, [g, ply]);
    return known && known.ply === ply ? known.fen : null;
}

export const GameRow = memo(function GameRow({
    game: g,
    v,
    opening,
    namedPly,
    listSearch,
    now,
}: {
    game: GameRecord;
    v: GameVerdict | undefined;
    // The Lichess name, or else our opening's, and the ply that name was reached at. Undefined: not
    // known yet.
    opening: string | null | undefined;
    namedPly: number | null | undefined;
    listSearch: string;
    now: Date | null;
}) {
    const leftPly = v?.leftPly;
    const total = g.sans.length;
    const ply =
        leftPly === undefined && namedPly === undefined
            ? null
            : thumbPly(total, leftPly ?? null, namedPly ?? null);
    const fen = useThumb(g, ply);
    const name = opening ?? (opening === null ? "Opening Chesshouse doesn't teach" : undefined);
    return (
        <li>
            <Link
                href={gameHref(g.id, listSearch)}
                className="flex min-h-11 items-start gap-3 py-3 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-sm:px-4 sm:-mx-3 sm:gap-4 sm:rounded-md sm:px-3"
            >
                <div className="flex min-w-0 flex-1 flex-col gap-x-4 sm:flex-row">
                    <div className="min-w-0 flex-1">
                        <p className="[overflow-wrap:anywhere]">
                            <span
                                className={cn(
                                    "font-medium",
                                    g.result === "win" && "text-success",
                                    g.result === "loss" && "text-destructive",
                                )}
                            >
                                {resultWords(g)}
                            </span>{" "}
                            <span className="text-muted-foreground">
                                against {withRating(g.opponent.name, g.opponent.rating)}
                            </span>
                        </p>
                        <p
                            className="mt-0.5 min-h-5 truncate text-sm text-muted-foreground"
                            title={name}
                        >
                            {name}
                        </p>
                        {leftPly !== undefined && (
                            <p
                                className={cn(
                                    "mt-0.5 text-sm",
                                    v?.leftBy === "you"
                                        ? "text-foreground"
                                        : "text-faint-foreground",
                                )}
                            >
                                {v?.leftBy === "you"
                                    ? `Left the line at move ${moveNo(leftPly)}`
                                    : `Opponent left the book at move ${moveNo(leftPly)}`}
                            </p>
                        )}
                    </div>
                    {/* On the right from sm; on phones one more line, "Blitz, today", so the names
                        keep the row's width. */}
                    <p className="mt-0.5 shrink-0 text-sm text-muted-foreground tabular-nums sm:text-right">
                        {timeClassWord(g.timeClass)}
                        {now && (
                            <>
                                <span className="sm:hidden">, </span>
                                <span className="sm:mt-0.5 sm:block">
                                    {whenPlayed(g.endTime, now)}
                                </span>
                            </>
                        )}
                    </p>
                </div>
                {/* Last in the markup so the link's name starts with the result, first on screen. */}
                <div className="order-first w-16 shrink-0 sm:w-18" aria-hidden={fen === null}>
                    <Thumb
                        fen={fen ?? EMPTY}
                        orientation={g.color}
                        label={ply === null ? "" : positionLabel(g.sans, ply)}
                    />
                </div>
            </Link>
        </li>
    );
});

const Thumb = memo(MiniBoard);

// "Board after 5...a6", "Board at the end of the game".
function positionLabel(sans: string[], ply: number): string {
    if (ply === 0) return "Board at the start of the game";
    if (ply === sans.length) return "Board at the end of the game";
    return `Board after ${moveNo(ply - 1)}${ply % 2 === 1 ? "." : "..."}${sans[ply - 1]}`;
}
