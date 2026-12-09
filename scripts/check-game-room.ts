// Proves the game server's rules with a fake clock (no sockets, no waiting).
// Run via tsx (part of `pnpm check`). Any change to room.ts / lobby.ts adds cases here.
import { DISCONNECT_GRACE_MS, FIRST_MOVE_MS, Room, type Timers } from "../apps/game/src/room";
import { Lobby } from "../apps/game/src/lobby";
import type { TimeControl } from "@chesshouse/shared/protocol";

class FakeTimers implements Timers {
    t = 0;
    private seq = 0;
    private queue = new Map<number, { at: number; fn: () => void }>();
    now() {
        return this.t;
    }
    setTimeout(fn: () => void, ms: number) {
        const id = ++this.seq;
        this.queue.set(id, { at: this.t + Math.max(0, ms), fn });
        return id;
    }
    clearTimeout(handle: unknown) {
        this.queue.delete(handle as number);
    }
    advance(ms: number) {
        const target = this.t + ms;
        for (;;) {
            let next: [number, { at: number; fn: () => void }] | undefined;
            for (const entry of this.queue) {
                if (entry[1].at <= target && (!next || entry[1].at < next[1].at)) next = entry;
            }
            if (!next) break;
            this.queue.delete(next[0]);
            this.t = next[1].at;
            next[1].fn();
        }
        this.t = target;
    }
}

let passed = 0;
const failures: string[] = [];
function check(label: string, ok: boolean, detail = "") {
    if (ok) passed++;
    else failures.push(`${label}${detail ? `: ${detail}` : ""}`);
}

const W = { userId: "w", name: "White" };
const B = { userId: "b", name: "Black" };

function room(tc: TimeControl = "3+2") {
    const timers = new FakeTimers();
    const r = new Room(
        "00000000-0000-4000-8000-000000000000",
        W,
        B,
        {
            timeControl: tc,
            feeCents: 2000,
            prizeCents: 3500,
            practice: true,
        },
        timers,
    );
    return { r, timers };
}

// Legality, turn order, stale ply
{
    const { r } = room();
    check("illegal move rejected", r.applyMove("w", 0, { from: "e2", to: "e5" }).ok === false);
    const wrongTurn = r.applyMove("b", 0, { from: "e7", to: "e5" });
    check("wrong turn rejected", !wrongTurn.ok && wrongTurn.error === "not_your_turn");
    check("spectator cannot move", !r.applyMove("x", 0, { from: "e2", to: "e4" }).ok);
    check("legal move accepted", r.applyMove("w", 0, { from: "e2", to: "e4" }).ok);
    const stale = r.applyMove("b", 0, { from: "e7", to: "e5" });
    check("stale ply rejected", !stale.ok && stale.error === "stale_ply");
    check("move list recorded", r.moves.join(" ") === "e4");
}

// Checkmate (fool's mate)
{
    const { r } = room();
    r.applyMove("w", 0, { from: "f2", to: "f3" });
    r.applyMove("b", 1, { from: "e7", to: "e5" });
    r.applyMove("w", 2, { from: "g2", to: "g4" });
    r.applyMove("b", 3, { from: "d8", to: "h4" });
    check("checkmate ends the game", r.status === "ended");
    check("mated side loses", r.result?.winner === "black" && r.result?.reason === "checkmate");
    check("no moves after the end", !r.applyMove("w", 4, { from: "a2", to: "a3" }).ok);
}

// Clocks: nothing runs before the first move; increment; timeout by timer
{
    const { r, timers } = room("1+0");
    timers.advance(10_000);
    check("no clock before the first move", r.remaining("white") === 60_000);
    r.applyMove("w", 0, { from: "e2", to: "e4" });
    timers.advance(5_000);
    check("black's clock runs after white moves", r.remaining("black") === 55_000);
    check("white's clock is paused", r.remaining("white") === 60_000);
    timers.advance(55_000);
    check("flag falls on time", r.status === "ended" && r.result?.reason === "timeout");
    check("flagged side loses", r.result?.winner === "white");
}
{
    const { r, timers } = room("3+2");
    r.applyMove("w", 0, { from: "e2", to: "e4" });
    r.applyMove("b", 1, { from: "e7", to: "e5" });
    timers.advance(10_000);
    r.applyMove("w", 2, { from: "g1", to: "f3" });
    check("increment added after a move", r.remaining("white") === 180_000 - 10_000 + 2_000);
}
{
    // A move that arrives after zero loses even if the flag timer has not fired yet.
    const { r, timers } = room("1+0");
    r.applyMove("w", 0, { from: "e2", to: "e4" });
    timers.t += 61_000; // jump the clock without running timers
    const late = r.applyMove("b", 1, { from: "e7", to: "e5" });
    check(
        "late move loses on time",
        !late.ok && late.error === "flagged" && r.result?.winner === "white",
    );
}

// First-move abort
{
    const { r, timers } = room();
    timers.advance(FIRST_MOVE_MS);
    check("no first move aborts", r.status === "ended" && r.result?.reason === "aborted");
    check("abort has no winner", r.result?.winner === null);
}

// Resign
{
    const { r } = room();
    r.applyMove("w", 0, { from: "e2", to: "e4" });
    check("resign accepted", r.resign("b").ok);
    check("resigner loses", r.result?.winner === "white" && r.result?.reason === "resignation");
    check("spectator cannot resign", !room().r.resign("x").ok);
}

// Disconnect grace
{
    const { r, timers } = room();
    r.connect("w");
    r.connect("b");
    r.applyMove("w", 0, { from: "e2", to: "e4" });
    r.disconnect("b");
    timers.advance(DISCONNECT_GRACE_MS - 1_000);
    check("still playing inside grace", r.status === "playing");
    r.connect("b");
    timers.advance(5_000);
    check("reconnect cancels forfeit", r.status === "playing");
    r.disconnect("w");
    timers.advance(DISCONNECT_GRACE_MS);
    check("abandoning forfeits", r.result?.winner === "black" && r.result?.reason === "abandoned");
}
{
    // A second tab keeps the player connected.
    const { r, timers } = room();
    r.connect("w");
    r.connect("w");
    r.applyMove("w", 0, { from: "e2", to: "e4" });
    r.disconnect("w");
    timers.advance(DISCONNECT_GRACE_MS * 2);
    check("one tab closing is not abandonment", r.status === "playing");
}

// Snapshot
{
    const { r } = room();
    check(
        "snapshot gives seat",
        r.snapshot("w").you === "white" && r.snapshot("b").you === "black",
    );
    check("snapshot spectator", r.snapshot("x").you === "spectator");
}

// Lobby: prize rule, one open game per user, join, practice rooms never settle
{
    const timers = new FakeTimers();
    let settled = 0;
    let lobbyChanges = 0;
    const lobby = new Lobby(
        {
            onLobbyChange: () => lobbyChanges++,
            onRoomChange: () => {},
            settle: async () => {
                settled++;
            },
        },
        timers,
    );
    const alice = { userId: "guest:a", name: "Alice", guest: true };
    const bob = { userId: "guest:b", name: "Bob", guest: true };

    check("prize above pot rejected", !lobby.create(alice, "5+3", 1000, 2001).ok);
    const g1 = lobby.create(alice, "5+3", 2000, 3500);
    const g2 = lobby.create(alice, "3+2", 2000, 3500);
    check(
        "one open game per user",
        lobby.list().length === 1 && g2.ok && lobby.list()[0]?.gameId === g2.game.gameId,
    );
    check("guest games are practice", lobby.list()[0]?.practice === true);
    check("cannot join own game", g2.ok && !lobby.join(alice, g2.game.gameId).ok);
    check("joining a replaced game fails", g1.ok && !lobby.join(bob, g1.game.gameId).ok);

    const joined = g2.ok ? lobby.join(bob, g2.game.gameId) : null;
    check("join starts a room", Boolean(joined?.ok) && lobby.list().length === 0);
    if (joined?.ok) {
        const r = joined.room;
        const seats = [r.white.userId, r.black.userId].sort().join(",");
        check("both players seated", seats === "guest:a,guest:b");
        r.resign(r.white.userId);
        await Promise.resolve();
        check("practice room never settles", settled === 0);
        check("ended room kept for reloads", lobby.rooms.has(r.id));
        timers.advance(10 * 60_000);
        check("ended room dropped after TTL", !lobby.rooms.has(r.id));
    }
    check("lobby notified of changes", lobbyChanges > 0);
}

if (failures.length) {
    console.error(`check-game-room: ${failures.length} failed, ${passed} passed`);
    for (const f of failures) console.error(`  x ${f}`);
    process.exit(1);
}
console.log(`check-game-room: ok (${passed} checks)`);
