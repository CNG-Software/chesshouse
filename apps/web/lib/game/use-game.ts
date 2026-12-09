"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { newGame, tryMove } from "@chesshouse/shared/chess";
import type { GameState } from "@chesshouse/shared/protocol";
import { getSocket } from "./socket";

type Promotion = "q" | "r" | "b" | "n";

export function useGame(gameId: string) {
    const [state, setState] = useState<GameState | null>(null);
    const [notFound, setNotFound] = useState(false);
    // When the last snapshot arrived (performance.now()), to tick the running clock locally.
    const receivedAt = useRef(0);

    useEffect(() => {
        const socket = getSocket();
        const unsubscribe = socket.subscribe((message) => {
            if (message.type === "state" && message.state.gameId === gameId) {
                receivedAt.current = performance.now();
                setState(message.state);
                setNotFound(false);
            } else if (message.type === "error" && message.code === "not_found") {
                setNotFound(true);
            }
        });
        socket.keep(`watch:${gameId}`, { type: "game.watch", gameId });
        return () => {
            unsubscribe();
            socket.drop(`watch:${gameId}`);
        };
    }, [gameId]);

    // Optimistic: show the move at once; the server's next snapshot confirms or rolls it back.
    const move = useCallback(
        (from: string, to: string, promotion?: Promotion): boolean => {
            if (!state || state.status !== "playing" || state.you === "spectator") return false;
            const game = newGame(state.fen);
            const applied = tryMove(game, { from, to, promotion });
            if (!applied) return false;
            getSocket().send({ type: "move", gameId, ply: state.ply, from, to, promotion });
            setState({
                ...state,
                fen: applied.fenAfter,
                ply: state.ply + 1,
                moves: [...state.moves, applied.san],
                lastMove: { from, to },
            });
            return true;
        },
        [gameId, state],
    );

    const resign = useCallback(() => getSocket().send({ type: "resign", gameId }), [gameId]);

    return { state, notFound, move, resign, receivedAt };
}

// The two clocks, ticking locally between server snapshots (the server stays authoritative).
export function useClocks(state: GameState | null, receivedAt: { current: number }) {
    const [now, setNow] = useState(() => performance.now());
    const running = state?.clocks.running ?? null;

    useEffect(() => {
        if (!running) return;
        const id = setInterval(() => setNow(performance.now()), 100);
        return () => clearInterval(id);
    }, [running]);

    if (!state) return { whiteMs: 0, blackMs: 0, running: null };
    const elapsed = running ? Math.max(0, now - receivedAt.current) : 0;
    return {
        whiteMs: Math.max(0, state.clocks.whiteMs - (running === "white" ? elapsed : 0)),
        blackMs: Math.max(0, state.clocks.blackMs - (running === "black" ? elapsed : 0)),
        running,
    };
}
