// One live game. The authoritative position, both clocks, and every way a game can end.
// Clients send intents; this decides. Time is measured HERE (server monotonic clock), never
// taken from a client.
import {
    endState,
    newGame,
    tryMove,
    turnOf,
    type Color,
    type MoveInput,
} from "@chesshouse/shared/chess";
import {
    parseTimeControl,
    type GameResult,
    type GameState,
    type TimeControl,
} from "@chesshouse/shared/protocol";

// A player with no open connection for this long forfeits ("abandoned").
export const DISCONNECT_GRACE_MS = 30_000;
// White must make the first move within this window or the game is aborted (no winner).
export const FIRST_MOVE_MS = 30_000;

export type Timers = {
    now(): number;
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
};

export const realTimers: Timers = {
    now: () => performance.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type Seat = { userId: string; name: string };

export type RoomTerms = {
    timeControl: TimeControl;
    feeCents: number;
    prizeCents: number;
    // Practice rooms never settle money (guest mode). Real stakes arrive in Phase 2.
    practice: boolean;
};

const other = (c: Color): Color => (c === "white" ? "black" : "white");

export class Room {
    readonly game = newGame();
    ply = 0;
    moves: string[] = [];
    lastMove: { from: string; to: string } | null = null;
    status: "playing" | "ended" = "playing";
    result: GameResult | null = null;
    // Set by the owner (Lobby): called after every change, including the end.
    onChange: (room: Room) => void = () => {};

    private ms: Record<Color, number>;
    private readonly incrementMs: number;
    private running: Color | null = null;
    private turnStartedAt = 0;
    private flagTimer: unknown = null;
    private firstMoveTimer: unknown = null;
    private readonly connections = new Map<string, number>();
    private readonly graceTimers = new Map<string, unknown>();

    constructor(
        readonly id: string,
        readonly white: Seat,
        readonly black: Seat,
        readonly terms: RoomTerms,
        private readonly timers: Timers = realTimers,
    ) {
        const { baseMs, incrementMs } = parseTimeControl(terms.timeControl);
        this.ms = { white: baseMs, black: baseMs };
        this.incrementMs = incrementMs;
        this.firstMoveTimer = timers.setTimeout(() => this.finish(null, "aborted"), FIRST_MOVE_MS);
    }

    colorOf(userId: string): Color | null {
        if (userId === this.white.userId) return "white";
        if (userId === this.black.userId) return "black";
        return null;
    }

    // Time left on a clock right now (the running clock is ticking).
    remaining(color: Color): number {
        const elapsed = this.running === color ? this.timers.now() - this.turnStartedAt : 0;
        return Math.max(0, Math.round(this.ms[color] - elapsed));
    }

    applyMove(userId: string, clientPly: number, input: MoveInput) {
        if (this.status === "ended") return { ok: false, error: "game_over" } as const;
        const color = this.colorOf(userId);
        if (!color) return { ok: false, error: "not_a_player" } as const;
        if (clientPly !== this.ply) return { ok: false, error: "stale_ply" } as const;
        if (turnOf(this.game) !== color) return { ok: false, error: "not_your_turn" } as const;

        // A move that arrives after the flag fell loses on time, even if the timer has not fired.
        const left = this.remaining(color);
        if (this.running === color && left <= 0) {
            this.finish(other(color), "timeout");
            return { ok: false, error: "flagged" } as const;
        }

        const move = tryMove(this.game, input);
        if (!move) return { ok: false, error: "illegal_move" } as const;

        if (this.running === color) this.ms[color] = left + this.incrementMs;
        if (this.ply === 0) {
            this.timers.clearTimeout(this.firstMoveTimer);
            this.firstMoveTimer = null;
        }
        this.ply += 1;
        this.moves.push(move.san);
        this.lastMove = { from: input.from, to: input.to };

        const end = endState(this.game);
        if (end.over) {
            this.finish(end.result === "draw" ? null : end.result, end.reason);
        } else {
            this.startClock(other(color));
            this.onChange(this);
        }
        return { ok: true } as const;
    }

    resign(userId: string) {
        const color = this.colorOf(userId);
        if (!color) return { ok: false, error: "not_a_player" } as const;
        if (this.status === "ended") return { ok: false, error: "game_over" } as const;
        this.finish(other(color), "resignation");
        return { ok: true } as const;
    }

    // A socket belonging to this user opened (or closed) the game.
    connect(userId: string) {
        if (!this.colorOf(userId)) return;
        this.connections.set(userId, (this.connections.get(userId) ?? 0) + 1);
        this.timers.clearTimeout(this.graceTimers.get(userId));
        this.graceTimers.delete(userId);
        this.onChange(this);
    }

    disconnect(userId: string) {
        const color = this.colorOf(userId);
        if (!color) return;
        const count = Math.max(0, (this.connections.get(userId) ?? 0) - 1);
        this.connections.set(userId, count);
        if (count === 0 && this.status === "playing") {
            this.graceTimers.set(
                userId,
                this.timers.setTimeout(
                    () => this.finish(other(color), "abandoned"),
                    DISCONNECT_GRACE_MS,
                ),
            );
        }
        this.onChange(this);
    }

    isConnected(userId: string): boolean {
        return (this.connections.get(userId) ?? 0) > 0;
    }

    snapshot(forUserId: string): GameState {
        const you = this.colorOf(forUserId) ?? "spectator";
        return {
            gameId: this.id,
            fen: this.game.fen(),
            ply: this.ply,
            moves: [...this.moves],
            lastMove: this.lastMove,
            white: { ...this.white, connected: this.isConnected(this.white.userId) },
            black: { ...this.black, connected: this.isConnected(this.black.userId) },
            you,
            timeControl: this.terms.timeControl,
            feeCents: this.terms.feeCents,
            prizeCents: this.terms.prizeCents,
            practice: this.terms.practice,
            clocks: {
                whiteMs: this.remaining("white"),
                blackMs: this.remaining("black"),
                running: this.running,
            },
            status: this.status,
            result: this.result,
        };
    }

    private startClock(color: Color) {
        this.running = color;
        this.turnStartedAt = this.timers.now();
        this.scheduleFlag(color);
    }

    private scheduleFlag(color: Color) {
        this.timers.clearTimeout(this.flagTimer);
        this.flagTimer = this.timers.setTimeout(() => {
            if (this.status === "ended" || this.running !== color) return;
            // Timers can fire early; only a clock that is really at zero loses.
            if (this.remaining(color) > 0) return this.scheduleFlag(color);
            this.finish(other(color), "timeout");
        }, this.remaining(color));
    }

    private finish(winner: Color | null, reason: string) {
        if (this.status === "ended") return;
        if (this.running) this.ms[this.running] = this.remaining(this.running);
        this.running = null;
        this.timers.clearTimeout(this.flagTimer);
        this.timers.clearTimeout(this.firstMoveTimer);
        for (const t of this.graceTimers.values()) this.timers.clearTimeout(t);
        this.graceTimers.clear();
        this.status = "ended";
        this.result = { winner, reason };
        this.onChange(this);
    }
}
