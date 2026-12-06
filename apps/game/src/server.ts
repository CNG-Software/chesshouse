// Fastify + ws. Phase 0: health check, authenticated socket, protocol validation.
// Matchmaking, clocks and move persistence arrive in Phase 1 (docs/roadmap.md).
import Fastify from "fastify";
import { WebSocketServer, type WebSocket } from "ws";
import { clientMessage, type ServerMessage } from "@chesshouse/shared/protocol";
import { userIdFromToken } from "./auth";

const app = Fastify({ logger: true });
app.get("/health", async () => ({ ok: true }));

const wss = new WebSocketServer({ noServer: true });

function send(socket: WebSocket, message: ServerMessage) {
    socket.send(JSON.stringify(message));
}

app.server.on("upgrade", async (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    // Browsers cannot set headers on a WebSocket, so the short-lived Supabase access token
    // rides the query string (over TLS in production). Never put a long-lived secret here.
    const userId = await userIdFromToken(url.searchParams.get("token") ?? undefined);
    if (!userId) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
        ws.on("message", (raw) => {
            let json: unknown;
            try {
                json = JSON.parse(raw.toString());
            } catch {
                return send(ws, { type: "error", code: "bad_json", message: "Invalid JSON" });
            }
            const parsed = clientMessage.safeParse(json);
            if (!parsed.success) {
                return send(ws, { type: "error", code: "bad_message", message: "Invalid message" });
            }
            const msg = parsed.data;
            if (msg.type === "ping") {
                return send(ws, { type: "pong", t: msg.t, serverTime: Date.now() });
            }
            send(ws, {
                type: "error",
                code: "not_implemented",
                message: `${msg.type} arrives in Phase 1`,
            });
        });
    });
});

const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: "0.0.0.0" });
