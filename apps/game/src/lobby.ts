// Open games waiting for an opponent, and the live rooms they become. In memory only:
// a server restart drops open games and live practice games (Phase 1b persists real ones).
import { randomInt, randomUUID } from "node:crypto";
import type { LobbyGame, TimeControl } from "@chesshouse/shared/protocol";
import type { Identity } from "./auth";
import { realTimers, Room, type Timers } from "./room";

// Ended rooms stay watchable (result screen, reloads) for this long, then are dropped.
export const ENDED_ROOM_TTL_MS = 10 * 60_000;

export type LobbyHooks = {
    onLobbyChange(): void;
    onRoomChange(room: Room): void;
    // Called once per real-money room when it ends. NEVER called for practice rooms.
    settle(room: Room): Promise<void>;
};

type OpenGame = LobbyGame;

export class Lobby {
    readonly open = new Map<string, OpenGame>();
    readonly rooms = new Map<string, Room>();

    constructor(
        private readonly hooks: LobbyHooks,
        private readonly timers: Timers = realTimers,
    ) {}

    list(): LobbyGame[] {
        return [...this.open.values()].sort((a, b) => b.createdAt - a.createdAt);
    }

    create(who: Identity, timeControl: TimeControl, feeCents: number, prizeCents: number) {
        // Same rule as the prize_within_pot check in 0001_core.sql.
        if (prizeCents > 2 * feeCents) return { ok: false, error: "prize_exceeds_pot" } as const;
        // One open game per user: a new one replaces the old.
        this.removeOpenGamesBy(who.userId, false);
        const game: OpenGame = {
            gameId: randomUUID(),
            creator: { userId: who.userId, name: who.name },
            timeControl,
            feeCents,
            prizeCents,
            // Phase 1a: every game is practice. Real stakes need accounts + create_match (Phase 2).
            practice: true,
            createdAt: Date.now(),
        };
        this.open.set(game.gameId, game);
        this.hooks.onLobbyChange();
        return { ok: true, game } as const;
    }

    cancel(who: Identity, gameId: string) {
        const game = this.open.get(gameId);
        if (!game || game.creator.userId !== who.userId)
            return { ok: false, error: "not_found" } as const;
        this.open.delete(gameId);
        this.hooks.onLobbyChange();
        return { ok: true } as const;
    }

    join(who: Identity, gameId: string) {
        const game = this.open.get(gameId);
        if (!game) return { ok: false, error: "not_found" } as const;
        if (game.creator.userId === who.userId) return { ok: false, error: "own_game" } as const;
        this.open.delete(gameId);

        const creator = { userId: game.creator.userId, name: game.creator.name };
        const joiner = { userId: who.userId, name: who.name };
        const creatorIsWhite = randomInt(2) === 0;
        const room = new Room(
            gameId,
            creatorIsWhite ? creator : joiner,
            creatorIsWhite ? joiner : creator,
            {
                timeControl: game.timeControl,
                feeCents: game.feeCents,
                prizeCents: game.prizeCents,
                practice: game.practice,
            },
            this.timers,
        );
        let ended = false;
        room.onChange = (r) => {
            this.hooks.onRoomChange(r);
            if (r.status === "ended" && !ended) {
                ended = true;
                if (!r.terms.practice) void this.hooks.settle(r);
                this.timers.setTimeout(() => this.rooms.delete(r.id), ENDED_ROOM_TTL_MS);
            }
        };
        this.rooms.set(gameId, room);
        this.hooks.onLobbyChange();
        return { ok: true, room } as const;
    }

    removeOpenGamesBy(userId: string, notify = true) {
        let changed = false;
        for (const [id, game] of this.open) {
            if (game.creator.userId === userId) {
                this.open.delete(id);
                changed = true;
            }
        }
        if (changed && notify) this.hooks.onLobbyChange();
    }
}
