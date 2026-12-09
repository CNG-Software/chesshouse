"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Flag, Loader2, WifiOff } from "lucide-react";
import type { GameState } from "@chesshouse/shared/protocol";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { clock, money, reasonText, timeControlLabel } from "@/lib/format";
import { useClocks, useGame } from "@/lib/game/use-game";
import { cn } from "@/lib/utils";

// The board needs the browser (drag + drop, window size): never server-render it.
const Board = dynamic(() => import("./board").then((m) => m.Board), {
    ssr: false,
    loading: () => <div className="aspect-square w-full animate-pulse rounded bg-walnut/60" />,
});

export function PlayView({ gameId }: { gameId: string }) {
    const { state, notFound, move, resign, receivedAt } = useGame(gameId);
    const clocks = useClocks(state, receivedAt);

    if (notFound && !state) return <NotFound />;
    if (!state) {
        return (
            <main className="grid min-h-[60dvh] place-items-center text-muted-foreground">
                <span className="flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> Setting up the board...
                </span>
            </main>
        );
    }

    const orientation = state.you === "black" ? "black" : "white";
    const top = orientation === "white" ? "black" : "white";
    const bottom = orientation;
    const sideToMove = state.fen.split(" ")[1] === "w" ? "white" : "black";
    const interactive = state.status === "playing" && state.you === sideToMove;

    return (
        <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="mx-auto flex w-full max-w-[min(100%,calc(100dvh-13rem))] flex-col gap-3">
                <PlayerBar
                    state={state}
                    color={top}
                    ms={top === "white" ? clocks.whiteMs : clocks.blackMs}
                />
                <div className="rounded shadow-board">
                    <Board
                        fen={state.fen}
                        orientation={orientation}
                        interactive={interactive}
                        lastMove={state.lastMove}
                        onMove={move}
                    />
                </div>
                <PlayerBar
                    state={state}
                    color={bottom}
                    ms={bottom === "white" ? clocks.whiteMs : clocks.blackMs}
                />
            </div>

            <aside className="flex flex-col gap-4">
                <StakesCard state={state} />
                <MovesCard moves={state.moves} />
                <Actions state={state} onResign={resign} />
            </aside>

            <ResultDialog state={state} />
        </main>
    );
}

function PlayerBar({
    state,
    color,
    ms,
}: {
    state: GameState;
    color: "white" | "black";
    ms: number;
}) {
    const player = state[color];
    const running = state.clocks.running === color;
    const low = ms < 20_000;
    const isYou = state.you === color;

    return (
        <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
                <span
                    className={cn(
                        "size-4 shrink-0 rounded-sm ring-1 ring-border",
                        color === "white" ? "bg-square-light" : "bg-neutral-900",
                    )}
                    aria-label={color}
                />
                <span className="truncate font-semibold">{player.name}</span>
                {isYou && <span className="text-xs text-brass">(you)</span>}
                {!player.connected && state.status === "playing" && (
                    <Badge
                        variant="outline"
                        className="gap-1 border-destructive/50 text-destructive"
                    >
                        <WifiOff className="size-3" aria-hidden /> away
                    </Badge>
                )}
            </div>
            <time
                className={cn(
                    "rounded-md px-3 py-1 font-mono text-2xl font-semibold tabular-nums ring-1 transition-colors",
                    running
                        ? low
                            ? "bg-destructive text-cream ring-destructive"
                            : "bg-brass text-primary-foreground ring-brass"
                        : "bg-card text-muted-foreground ring-border",
                )}
                aria-label={`${color} clock`}
            >
                {clock(ms)}
            </time>
        </div>
    );
}

function StakesCard({ state }: { state: GameState }) {
    return (
        <Card className="gap-3 py-5 shadow-card">
            <CardContent className="flex items-center justify-between px-5">
                <div>
                    <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                        Prize
                    </p>
                    <p className="font-display text-4xl font-semibold leading-none text-brass">
                        {money(state.prizeCents)}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Entry {money(state.feeCents)} each · {timeControlLabel(state.timeControl)}
                    </p>
                </div>
                {state.practice && (
                    <Badge variant="outline" className="border-brass/40 text-brass">
                        Practice
                    </Badge>
                )}
            </CardContent>
        </Card>
    );
}

function MovesCard({ moves }: { moves: string[] }) {
    const end = useRef<HTMLLIElement>(null);
    // Braces matter: newer browsers return a Promise from scrollIntoView, and an effect that
    // returns a Promise makes React warn.
    useEffect(() => {
        end.current?.scrollIntoView({ block: "nearest" });
    }, [moves.length]);

    const pairs: [string, string | undefined][] = [];
    for (let i = 0; i < moves.length; i += 2) pairs.push([moves[i]!, moves[i + 1]]);

    return (
        <Card className="gap-2 py-4 shadow-card">
            <CardHeader className="px-5">
                <CardTitle className="font-display text-xl">Moves</CardTitle>
            </CardHeader>
            <CardContent className="px-5">
                {pairs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">White to make the first move.</p>
                ) : (
                    <ol className="grid max-h-56 grid-cols-[2.5rem_1fr_1fr] gap-x-2 gap-y-1 overflow-y-auto font-mono text-sm tabular-nums lg:max-h-80">
                        {pairs.map(([white, black], i) => (
                            <li
                                key={i}
                                ref={i === pairs.length - 1 ? end : undefined}
                                className="contents"
                            >
                                <span className="text-muted-foreground">{i + 1}.</span>
                                <span>{white}</span>
                                <span>{black ?? ""}</span>
                            </li>
                        ))}
                    </ol>
                )}
            </CardContent>
        </Card>
    );
}

function Actions({ state, onResign }: { state: GameState; onResign: () => void }) {
    const [confirming, setConfirming] = useState(false);

    if (state.status === "ended" || state.you === "spectator") {
        return (
            <Button asChild size="lg">
                <Link href="/lobby">Back to the lobby</Link>
            </Button>
        );
    }

    return (
        <>
            <Button variant="outline" size="lg" onClick={() => setConfirming(true)}>
                <Flag aria-hidden /> Resign
            </Button>
            <Dialog open={confirming} onOpenChange={setConfirming}>
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle className="font-display text-2xl">
                            Resign this game?
                        </DialogTitle>
                        <DialogDescription>
                            Your opponent wins the {money(state.prizeCents)} prize
                            {state.practice ? " (practice)" : ""}.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setConfirming(false)}>
                            Keep playing
                        </Button>
                        <Button
                            variant="destructive"
                            onClick={() => {
                                onResign();
                                setConfirming(false);
                            }}
                        >
                            Resign
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

function ResultDialog({ state }: { state: GameState }) {
    const [dismissed, setDismissed] = useState(false);
    if (state.status !== "ended" || !state.result) return null;

    const { winner, reason } = state.result;
    const practice = state.practice ? " (practice)" : "";
    let title: string;
    let line: string;
    if (reason === "aborted") {
        title = "Game aborted";
        line = `No first move was made. Entry fees are refunded${practice}.`;
    } else if (winner === null) {
        title = "Draw";
        line = `Drawn ${reasonText(reason)}. Entry fees are refunded${practice}.`;
    } else if (state.you === "spectator") {
        title = `${state[winner].name} wins`;
        line = `${winner === "white" ? "White" : "Black"} won ${reasonText(reason)}.`;
    } else if (winner === state.you) {
        title = "You won";
        line = `Won ${reasonText(reason)}. Prize: ${money(state.prizeCents)}${practice}.`;
    } else {
        title = "You lost";
        line = `Lost ${reasonText(reason)}. ${state[winner].name} takes the ${money(state.prizeCents)} prize${practice}.`;
    }

    return (
        <Dialog open={!dismissed} onOpenChange={(open) => !open && setDismissed(true)}>
            <DialogContent className="text-center sm:max-w-md">
                <DialogHeader className="items-center sm:text-center">
                    <DialogTitle
                        className={cn(
                            "font-display text-5xl",
                            winner !== null && winner === state.you && "text-brass",
                        )}
                    >
                        {title}
                    </DialogTitle>
                    <DialogDescription className="text-base">{line}</DialogDescription>
                </DialogHeader>
                <DialogFooter className="sm:justify-center">
                    <Button variant="ghost" onClick={() => setDismissed(true)}>
                        View board
                    </Button>
                    <Button asChild>
                        <Link href="/lobby">Back to the lobby</Link>
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function NotFound() {
    return (
        <main className="mx-auto max-w-md px-4 py-24 text-center">
            <h1 className="font-display text-4xl font-semibold">Table not found</h1>
            <p className="mt-2 text-muted-foreground">
                This game has finished and been cleared, or never existed. Practice games are kept
                for 10 minutes after they end.
            </p>
            <Button asChild className="mt-6">
                <Link href="/lobby">Back to the lobby</Link>
            </Button>
        </main>
    );
}
