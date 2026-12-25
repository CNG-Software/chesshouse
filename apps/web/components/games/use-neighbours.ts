"use client";

// "Newer game" and "Older game" for the viewer's top row (the rule is neighbours.ts). When the
// list's order could still grow, or there is none (a hard reload), the history is read on in the
// background (lib/chesscom.ts loadAllGames), once the game itself has opened, and stopped when the
// viewer closes. A press on a side that isn't known yet is kept, and followed as soon as it is.
import { useEffect, useState } from "react";
import { gameOrder } from "@/components/games/game-order";
import { neighbours, type History } from "@/components/games/neighbours";
import { cachedGames, isChessComError, loadAllGames } from "@/lib/chesscom";

export type Direction = "newer" | "older";
// "end": no game that way. "waiting": pressed, and still looking. "failed": the look-up stopped.
export type StepState = "ready" | "end" | "waiting" | "failed";

export function useNeighbours({
    username,
    id,
    list,
    settled,
    onGo,
}: {
    username: string | null;
    id: string | null;
    list: string; // the list's search string
    settled: { id: string; found: boolean } | null; // the last game the viewer opened, or couldn't
    onGo: (id: string) => void;
}): { newer: StepState; older: StepState; press: (d: Direction) => void } {
    const [read, setRead] = useState<(History & { username: string }) | null>(null);
    const history = read?.username === username ? read : null;
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [pressed, setPressed] = useState<{ id: string; way: Direction } | null>(null);

    const stored = username ? gameOrder(username) : null;
    const inList = id !== null && stored?.complete === true && stored.ids.includes(id);
    // Not before the game is open: until then GameLoader may be reading the same months.
    const load = username !== null && settled !== null && !inList && !history?.complete;

    useEffect(() => {
        if (!load || !username) return;
        const ctrl = new AbortController();
        const { signal } = ctrl;
        (async () => {
            const cached = await cachedGames(username);
            if (signal.aborted) return;
            setRead((h) =>
                h?.username === username
                    ? h
                    : { username, games: cached, checked: 0, complete: false },
            );
            const res = await loadAllGames(username, {
                signal,
                onProgress: (p) => {
                    if (signal.aborted) return;
                    setRead({ username, games: p.games, checked: p.checked, complete: p.done });
                },
            });
            if (!signal.aborted && isChessComError(res)) setFailed(true);
        })().catch(() => {
            if (!signal.aborted) setFailed(true);
        });
        return () => ctrl.abort();
    }, [load, username, attempt]);

    const gone = settled?.id === id && settled?.found === false;
    const sides = id !== null ? neighbours(id, stored, list, history) : null;
    const waiting = pressed?.id === id ? pressed.way : null;
    const target = waiting && sides ? sides[waiting].id : null;

    // The game that was waited for has turned up.
    useEffect(() => {
        if (!target) return;
        setPressed(null);
        onGo(target);
    }, [target]); // once per target, whatever `onGo` is by then

    const state = (d: Direction): StepState => {
        const side = sides?.[d];
        if (!side || gone || side.end) return "end";
        if (side.id) return "ready";
        if (waiting !== d) return "ready";
        return failed ? "failed" : "waiting";
    };
    return {
        newer: state("newer"),
        older: state("older"),
        press: (d) => {
            const side = sides?.[d];
            if (!side || id === null || state(d) === "end") return;
            if (side.id) {
                setPressed(null);
                onGo(side.id);
                return;
            }
            setPressed({ id, way: d });
            if (failed) {
                setFailed(false);
                setAttempt((n) => n + 1);
            }
        },
    };
}
