# Game server

Scope: `apps/game/**`, `packages/shared/src/{chess,protocol}.ts`.

- **The server is authoritative.** Clients send intents; `Room.applyMove` checks the seat, the ply, whose turn it is, and legality (via `packages/shared/chess.ts`). (initial commit)
- **Every move carries the client's ply count**, so a stale or duplicate send is rejected (`stale_ply`) rather than misapplied. (initial commit)
- **Socket auth uses the Supabase access token in the query string.** Browsers can't set WebSocket headers. It must be a short-lived token, over TLS in production. (initial commit)
- **Settlement idempotency keys are derived from the match** (`settle:<id>:pay|hold`, `refund:<id>`), so a retry after a crash can't pay twice. (initial commit)
- **`apps/game` bundles `@chesshouse/shared` with tsup** (`noExternal`), because shared ships TypeScript source. (initial commit)
- **Guest mode behind `ALLOW_GUESTS=1`, practice only.** Guests are `guest:<uuid>` with a display name, and games live in memory. `Lobby` only calls `settle` for non-practice rooms, and `check-game-room` checks it. (Phase 1a commit)
- **Clocks start on White's first move, with 30s to make it before an abort.** Increment is added after each move. A move arriving after zero loses even if the flag timer hasn't fired. Known simplification: a timeout always loses, even when the opponent has no mating material (FIDE would call it a draw). (Phase 1a commit)
- **Disconnect grace is 30s per player, counted across all their sockets.** One closed tab isn't abandonment. A heartbeat every 15s terminates dead sockets so the grace period actually starts. (Phase 1a commit)
- **The server pushes one full `state` snapshot per change** instead of deltas. It's tiny for chess, and a reconnect is just "watch again". (Phase 1a commit)
- **One open game per user, dropped when their last socket closes.** That way no one joins a game whose creator has gone. (Phase 1a commit)
