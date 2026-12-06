// Every WebSocket message, both directions. Validated on BOTH ends.
// Add a message type here first, then handle it.
import { z } from "zod";

const square = z.string().regex(/^[a-h][1-8]$/);
const matchId = z.string().uuid();

export const clientMessage = z.discriminatedUnion("type", [
    z.object({ type: z.literal("join"), matchId }),
    z.object({
        type: z.literal("move"),
        matchId,
        // The client's ply count, so a stale or duplicate send is rejected, not misapplied.
        ply: z.number().int().nonnegative(),
        from: square,
        to: square,
        promotion: z.enum(["q", "r", "b", "n"]).optional(),
    }),
    z.object({ type: z.literal("resign"), matchId }),
    z.object({ type: z.literal("ping"), t: z.number() }),
]);
export type ClientMessage = z.infer<typeof clientMessage>;

const clocks = z.object({ whiteMs: z.number().int(), blackMs: z.number().int() });

export const serverMessage = z.discriminatedUnion("type", [
    z.object({
        type: z.literal("state"),
        matchId,
        fen: z.string(),
        ply: z.number().int(),
        you: z.enum(["white", "black", "spectator"]),
        clocks,
    }),
    z.object({
        type: z.literal("moved"),
        matchId,
        ply: z.number().int(),
        san: z.string(),
        uci: z.string(),
        fen: z.string(),
        clocks,
    }),
    z.object({
        type: z.literal("ended"),
        matchId,
        result: z.enum(["white", "black", "draw"]),
        reason: z.string(),
    }),
    z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
    z.object({ type: z.literal("pong"), t: z.number(), serverTime: z.number() }),
]);
export type ServerMessage = z.infer<typeof serverMessage>;
