// One live game: the authoritative position. Clocks and disconnect timers land here in
// Phase 1. Clients send intents; this decides.
import {
    endState,
    newGame,
    tryMove,
    turnOf,
    type Color,
    type MoveInput,
} from "@chesshouse/shared/chess";

export type Seat = { userId: string; color: Color };

export class Room {
    readonly game = newGame();
    ply = 0;

    constructor(
        readonly matchId: string,
        readonly seats: [Seat, Seat],
    ) {}

    colorOf(userId: string): Color | null {
        return this.seats.find((s) => s.userId === userId)?.color ?? null;
    }

    applyMove(userId: string, clientPly: number, input: MoveInput) {
        const color = this.colorOf(userId);
        if (!color) return { error: "not_a_player" } as const;
        if (clientPly !== this.ply) return { error: "stale_ply" } as const;
        if (turnOf(this.game) !== color) return { error: "not_your_turn" } as const;
        const move = tryMove(this.game, input);
        if (!move) return { error: "illegal_move" } as const;
        this.ply += 1;
        return { move, end: endState(this.game) } as const;
    }
}
