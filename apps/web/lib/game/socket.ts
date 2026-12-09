// The ONE WebSocket to the game server, shared by every page. Reconnects with backoff, and
// re-sends "standing" subscriptions (lobby, watched games) after every reconnect, so a page
// never has to know the connection dropped. Every incoming message is validated with zod.
"use client";

import { serverMessage, type ClientMessage, type ServerMessage } from "@chesshouse/shared/protocol";
import { getGuest } from "@/lib/guest";

export type SocketStatus = "connecting" | "open" | "closed";
type Listener = (message: ServerMessage) => void;

function serverUrl(): string {
    // Default: same host as the page, port 8787 (also works from a phone on the LAN).
    return process.env.NEXT_PUBLIC_GAME_SERVER_URL || `ws://${window.location.hostname}:8787`;
}

class GameSocket {
    status: SocketStatus = "connecting";
    me: { userId: string; name: string } | null = null;

    private ws: WebSocket | null = null;
    private retry = 0;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly listeners = new Set<Listener>();
    private readonly statusListeners = new Set<() => void>();
    private readonly standing = new Map<string, ClientMessage>();
    private queue: ClientMessage[] = [];

    constructor() {
        this.connect();
    }

    subscribe(listener: Listener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    onStatus(listener: () => void): () => void {
        this.statusListeners.add(listener);
        return () => this.statusListeners.delete(listener);
    }

    send(message: ClientMessage) {
        if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
        else this.queue.push(message);
    }

    // A subscription that must survive reconnects (re-sent on every open).
    keep(key: string, message: ClientMessage) {
        this.standing.set(key, message);
        this.send(message);
    }

    drop(key: string) {
        this.standing.delete(key);
    }

    // Reconnect now (e.g. after a name change, which travels in the URL).
    reconnect() {
        this.ws?.close();
    }

    private setStatus(status: SocketStatus) {
        this.status = status;
        for (const l of this.statusListeners) l();
    }

    private connect() {
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.retryTimer = null;
        const guest = getGuest();
        const url = `${serverUrl()}/?guest=${guest.id}&name=${encodeURIComponent(guest.name)}`;
        this.setStatus("connecting");
        const ws = new WebSocket(url);
        this.ws = ws;

        ws.onopen = () => {
            this.retry = 0;
            this.setStatus("open");
            for (const message of this.standing.values()) ws.send(JSON.stringify(message));
            const queued = this.queue;
            this.queue = [];
            for (const message of queued) ws.send(JSON.stringify(message));
        };
        ws.onmessage = (event) => {
            let json: unknown;
            try {
                json = JSON.parse(String(event.data));
            } catch {
                return;
            }
            const parsed = serverMessage.safeParse(json);
            if (!parsed.success) {
                console.warn("Ignoring invalid server message", parsed.error);
                return;
            }
            if (parsed.data.type === "hello") {
                this.me = { userId: parsed.data.userId, name: parsed.data.name };
                for (const l of this.statusListeners) l();
            }
            for (const l of this.listeners) l(parsed.data);
        };
        ws.onclose = () => {
            if (this.ws !== ws) return;
            this.setStatus("closed");
            const delay = Math.min(10_000, 500 * 2 ** this.retry++);
            this.retryTimer = setTimeout(() => this.connect(), delay);
        };
    }
}

let instance: GameSocket | null = null;

export function getSocket(): GameSocket {
    instance ??= new GameSocket();
    return instance;
}
