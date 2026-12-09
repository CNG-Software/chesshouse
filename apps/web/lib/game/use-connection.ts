"use client";

import { useEffect, useState } from "react";
import { getSocket, type SocketStatus } from "./socket";

// Connection status + who the server says we are.
export function useConnection(): {
    status: SocketStatus;
    me: { userId: string; name: string } | null;
} {
    const [snapshot, setSnapshot] = useState<{
        status: SocketStatus;
        me: { userId: string; name: string } | null;
    }>({ status: "connecting", me: null });

    useEffect(() => {
        const socket = getSocket();
        const update = () => setSnapshot({ status: socket.status, me: socket.me });
        update();
        return socket.onStatus(update);
    }, []);

    return snapshot;
}
