"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { LobbyGame, TimeControl } from "@chesshouse/shared/protocol";
import { getSocket } from "./socket";

export function useLobby() {
    const router = useRouter();
    const [games, setGames] = useState<LobbyGame[] | null>(null);
    const [waitingOn, setWaitingOn] = useState<string | null>(null);

    useEffect(() => {
        const socket = getSocket();
        const unsubscribe = socket.subscribe((message) => {
            switch (message.type) {
                case "lobby":
                    setGames(message.games);
                    // Our open game vanished (joined elsewhere, or dropped on reconnect).
                    setWaitingOn((id) =>
                        id && message.games.some((g) => g.gameId === id) ? id : null,
                    );
                    break;
                case "game.created":
                    setWaitingOn(message.gameId);
                    break;
                case "game.started":
                    router.push(`/play/${message.gameId}`);
                    break;
                case "error":
                    if (["not_found", "own_game", "prize_exceeds_pot"].includes(message.code)) {
                        toast.error(message.message);
                    }
                    break;
            }
        });
        socket.keep("lobby", { type: "lobby.subscribe" });
        return () => {
            unsubscribe();
            socket.drop("lobby");
        };
    }, [router]);

    const create = useCallback(
        (timeControl: TimeControl, feeCents: number, prizeCents: number) =>
            getSocket().send({ type: "game.create", timeControl, feeCents, prizeCents }),
        [],
    );
    const cancel = useCallback((gameId: string) => {
        getSocket().send({ type: "game.cancel", gameId });
        setWaitingOn(null);
    }, []);
    const join = useCallback(
        (gameId: string) => getSocket().send({ type: "game.join", gameId }),
        [],
    );

    return { games, waitingOn, create, cancel, join };
}
