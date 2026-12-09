// Every WebSocket message, both directions. Validated on BOTH ends.
// Add a message type here first, then handle it.
import { z } from "zod";

// The only time controls offered ("minutes+increment seconds"). Matches the
// time_control check in supabase/migrations/0001_core.sql.
export const TIME_CONTROLS = ["1+0", "3+0", "3+2", "5+0", "5+3", "10+0", "10+5", "15+10"] as const;
export type TimeControl = (typeof TIME_CONTROLS)[number];

export function parseTimeControl(tc: TimeControl): { baseMs: number; incrementMs: number } {
    const [minutes, increment] = tc.split("+").map(Number) as [number, number];
    return { baseMs: minutes * 60_000, incrementMs: increment * 1000 };
}

const square = z.string().regex(/^[a-h][1-8]$/);
const gameId = z.string().uuid();
const cents = z.number().int().nonnegative();
const color = z.enum(["white", "black"]);

export const clientMessage = z.discriminatedUnion("type", [
    z.object({ type: z.literal("lobby.subscribe") }),
    z.object({
        type: z.literal("game.create"),
        timeControl: z.enum(TIME_CONTROLS),
        // Display-only in guest mode ("practice"). Real stakes go through create_match.
        feeCents: cents,
        prizeCents: cents,
    }),
    z.object({ type: z.literal("game.cancel"), gameId }),
    z.object({ type: z.literal("game.join"), gameId }),
    // Open (or re-open after a reload) a game: players get their seat back, others spectate.
    z.object({ type: z.literal("game.watch"), gameId }),
    z.object({
        type: z.literal("move"),
        gameId,
        // The client's ply count, so a stale or duplicate send is rejected, not misapplied.
        ply: z.number().int().nonnegative(),
        from: square,
        to: square,
        promotion: z.enum(["q", "r", "b", "n"]).optional(),
    }),
    z.object({ type: z.literal("resign"), gameId }),
    z.object({ type: z.literal("ping"), t: z.number() }),
]);
export type ClientMessage = z.infer<typeof clientMessage>;

const player = z.object({ userId: z.string(), name: z.string(), connected: z.boolean() });

export const lobbyGame = z.object({
    gameId,
    creator: z.object({ userId: z.string(), name: z.string() }),
    timeControl: z.enum(TIME_CONTROLS),
    feeCents: cents,
    prizeCents: cents,
    practice: z.boolean(),
    createdAt: z.number(),
});
export type LobbyGame = z.infer<typeof lobbyGame>;

const clocks = z.object({
    whiteMs: z.number().int(),
    blackMs: z.number().int(),
    // Whose clock is running (null before the first move and after the end).
    running: color.nullable(),
});
export type Clocks = z.infer<typeof clocks>;

const result = z.object({
    winner: color.nullable(), // null = draw
    reason: z.string(),
});
export type GameResult = z.infer<typeof result>;

export const gameState = z.object({
    gameId,
    fen: z.string(),
    ply: z.number().int(),
    moves: z.array(z.string()), // SAN
    lastMove: z.object({ from: square, to: square }).nullable(),
    white: player,
    black: player,
    you: z.enum(["white", "black", "spectator"]),
    timeControl: z.enum(TIME_CONTROLS),
    feeCents: cents,
    prizeCents: cents,
    practice: z.boolean(),
    clocks,
    status: z.enum(["playing", "ended"]),
    result: result.nullable(),
});
export type GameState = z.infer<typeof gameState>;

export const serverMessage = z.discriminatedUnion("type", [
    z.object({ type: z.literal("hello"), userId: z.string(), name: z.string() }),
    z.object({ type: z.literal("lobby"), games: z.array(lobbyGame) }),
    // Sent to the creator once their open game is created (so they can wait on it).
    z.object({ type: z.literal("game.created"), gameId }),
    // Sent to both players when an opponent joins: navigate to the board.
    z.object({ type: z.literal("game.started"), gameId }),
    // Full snapshot: on watch, on every move, on connect/disconnect, and at the end.
    z.object({ type: z.literal("state"), state: gameState }),
    z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
    z.object({ type: z.literal("pong"), t: z.number(), serverTime: z.number() }),
]);
export type ServerMessage = z.infer<typeof serverMessage>;
