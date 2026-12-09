// Fastify + ws: authenticates each socket, then routes messages to the Lobby and Rooms.
// Every change is pushed to watchers as a full `state` snapshot.
import Fastify from "fastify";
import { WebSocketServer, type WebSocket } from "ws";
import { clientMessage, type ServerMessage } from "@chesshouse/shared/protocol";
import { guestsAllowed, identify, type Identity } from "./auth";
import { Lobby } from "./lobby";
import type { Room } from "./room";

type Client = {
    ws: WebSocket;
    who: Identity;
    lobby: boolean;
    // Games this socket has open; `seated` = the ones it counts as a player's connection for.
    watching: Set<string>;
    seated: Set<string>;
    alive: boolean;
};

const clients = new Set<Client>();

function send(ws: WebSocket, message: ServerMessage) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
}

function sendToUser(userId: string, message: ServerMessage) {
    for (const c of clients) if (c.who.userId === userId) send(c.ws, message);
}

const lobby = new Lobby({
    onLobbyChange() {
        const message: ServerMessage = { type: "lobby", games: lobby.list() };
        for (const c of clients) if (c.lobby) send(c.ws, message);
    },
    onRoomChange(room: Room) {
        for (const c of clients) {
            if (c.watching.has(room.id)) {
                send(c.ws, { type: "state", state: room.snapshot(c.who.userId) });
            }
        }
    },
    async settle(room: Room) {
        // Phase 2: real-money rooms call settle()/refund() from ./settle here.
        throw new Error(`settlement not wired yet for room ${room.id}`);
    },
});

function error(ws: WebSocket, code: string, message = code) {
    send(ws, { type: "error", code, message });
}

function handle(c: Client, raw: string) {
    let json: unknown;
    try {
        json = JSON.parse(raw);
    } catch {
        return error(c.ws, "bad_json", "Invalid JSON");
    }
    const parsed = clientMessage.safeParse(json);
    if (!parsed.success) return error(c.ws, "bad_message", "Invalid message");
    const msg = parsed.data;

    switch (msg.type) {
        case "ping":
            return send(c.ws, { type: "pong", t: msg.t, serverTime: Date.now() });

        case "lobby.subscribe":
            c.lobby = true;
            return send(c.ws, { type: "lobby", games: lobby.list() });

        case "game.create": {
            const r = lobby.create(c.who, msg.timeControl, msg.feeCents, msg.prizeCents);
            if (!r.ok) return error(c.ws, r.error, "The prize cannot exceed both entry fees");
            return send(c.ws, { type: "game.created", gameId: r.game.gameId });
        }

        case "game.cancel": {
            const r = lobby.cancel(c.who, msg.gameId);
            if (!r.ok) return error(c.ws, r.error);
            return;
        }

        case "game.join": {
            const r = lobby.join(c.who, msg.gameId);
            if (!r.ok) {
                const text =
                    r.error === "own_game" ? "That's your own game" : "Game no longer open";
                return error(c.ws, r.error, text);
            }
            const started: ServerMessage = { type: "game.started", gameId: r.room.id };
            sendToUser(r.room.white.userId, started);
            sendToUser(r.room.black.userId, started);
            return;
        }

        case "game.watch": {
            const room = lobby.rooms.get(msg.gameId);
            if (!room) return error(c.ws, "not_found", "Game not found");
            c.watching.add(room.id);
            if (room.colorOf(c.who.userId) && !c.seated.has(room.id)) {
                c.seated.add(room.id);
                room.connect(c.who.userId); // broadcasts the new state
            } else {
                send(c.ws, { type: "state", state: room.snapshot(c.who.userId) });
            }
            return;
        }

        case "move": {
            const room = lobby.rooms.get(msg.gameId);
            if (!room) return error(c.ws, "not_found", "Game not found");
            const r = room.applyMove(c.who.userId, msg.ply, msg);
            if (!r.ok) {
                error(c.ws, r.error);
                // Resync the sender so an optimistic local move is rolled back.
                send(c.ws, { type: "state", state: room.snapshot(c.who.userId) });
            }
            return;
        }

        case "resign": {
            const room = lobby.rooms.get(msg.gameId);
            if (!room) return error(c.ws, "not_found", "Game not found");
            const r = room.resign(c.who.userId);
            if (!r.ok) return error(c.ws, r.error);
            return;
        }
    }
}

function close(c: Client) {
    clients.delete(c);
    for (const id of c.seated) lobby.rooms.get(id)?.disconnect(c.who.userId);
    const stillHere = [...clients].some((other) => other.who.userId === c.who.userId);
    if (!stillHere) lobby.removeOpenGamesBy(c.who.userId);
}

const app = Fastify({ logger: true });
app.get("/health", async () => ({ ok: true, guests: guestsAllowed() }));

const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });

app.server.on("upgrade", async (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    // Browsers cannot set headers on a WebSocket, so the short-lived Supabase access token (or
    // the guest id) rides the query string, over TLS in production. Never a long-lived secret.
    const who = await identify(url);
    if (!who) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
        const c: Client = {
            ws,
            who,
            lobby: false,
            watching: new Set(),
            seated: new Set(),
            alive: true,
        };
        clients.add(c);
        send(ws, { type: "hello", userId: who.userId, name: who.name });
        ws.on("message", (raw) => handle(c, raw.toString()));
        ws.on("pong", () => (c.alive = true));
        ws.on("close", () => close(c));
    });
});

// Drop sockets that stop answering (laptop lid closed, network gone) so disconnect grace starts.
setInterval(() => {
    for (const c of clients) {
        if (!c.alive) {
            c.ws.terminate();
            continue;
        }
        c.alive = false;
        c.ws.ping();
    }
}, 15_000).unref();

const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: "0.0.0.0" });
app.log.info(guestsAllowed() ? "Guest mode ON (practice games only)" : "Guest mode off");
