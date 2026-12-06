# Game server

Scope: `apps/game/**`, `packages/shared/src/{chess,protocol}.ts`.

- **The server is authoritative.** Clients send intents; `Room.applyMove` checks the seat, the ply, whose turn it is, and legality (via `packages/shared/chess.ts`). (initial commit)
- **Every move carries the client's ply count**, so a stale or duplicate send is rejected (`stale_ply`) rather than misapplied. (initial commit)
- **Socket auth uses the Supabase access token in the query string.** Browsers can't set WebSocket headers. It must be a short-lived token, over TLS in production. (initial commit)
- **Settlement idempotency keys are derived from the match** (`settle:<id>:pay|hold`, `refund:<id>`), so a retry after a crash can't pay twice. (initial commit)
- **`apps/game` bundles `@chesshouse/shared` with tsup** (`noExternal`), because shared ships TypeScript source. (initial commit)
