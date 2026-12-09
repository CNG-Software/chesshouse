# Chesshouse

**Head-to-head, real-money online chess.** Two players each pay an entry fee, the prize is announced **before** the game starts, the winner takes the prize, and the house keeps the difference (the rake). Example: $20 + $20 in, $35 prize, $5 to the house. **No spectator ever stakes anything.** There is no betting on other people's games, no odds and no pools. A feature that lets a non-player put money on a result is out of scope, and it needs a decision entry and legal review before anyone prototypes it.

Online only. The product name is **Chesshouse** (one word, capital C).

This file is the **single source of truth** for what Chesshouse is, its stack, and how we work on it. Read it top to bottom before doing anything.

---

## Non-negotiables (money + fairness)

1. **The server decides.** Clients send move _intents_. `apps/game` validates every move through `packages/shared/src/chess.ts`, owns both clocks, and declares the result. Nothing a client sends is trusted for legality, time or outcome.
2. **Money moves only through Postgres functions:** `record_deposit`, `create_match`, `join_match`, `settle_match`, `refund_match`, and later withdrawals. Each one is `SECURITY DEFINER`, executable by `service_role` only, locks the match or wallet row first, and is **idempotent on a caller key**. No TypeScript ever inserts or updates a ledger or balance row directly. `_ledger_post` is the only writer of ledger rows.
3. **Double-entry, append-only ledger.** Every transaction's entries sum to 0 (a deferred trigger checks it). `balance_cents` is a cache only `_ledger_post` writes. Corrections are new reversing transactions, never edits or deletes, and triggers reject updates and deletes.
4. **Integer cents everywhere** (`*_cents`, `bigint` in SQL). No floats. Amounts become display strings only through `packages/shared/src/money.ts`.
5. **The prize is fixed when the match is created.** `prize_cents <= 2 * entry_fee_cents` is a DB check. The rake is `2 * fee - prize`, computed in `settle_match` and never passed in.
6. **Payout holds.** A match flagged by anti-cheat settles with `p_hold := true`: the result is recorded and the money stays in escrow (status `held`) until review.
7. **Compliance gates run on the server,** inside the create, join and withdraw functions, never just in the UI (`TODO(Phase 3)` markers in `0001_core.sql`).

## Stack (authoritative — update here when it changes)

- **Monorepo**: pnpm workspaces + Turborepo: `apps/web`, `apps/game`, `packages/shared`, `supabase/`.
- **Web**: Next.js (App Router) + React 19 + TypeScript (strict) + Tailwind v4 + shadcn/ui (`apps/web/components.json`). Board: `react-chessboard` (MIT; `chessground` is GPL-3.0, which a closed product can't ship). Hosted on Vercel.
- **Game server**: Node + Fastify + `ws`, long-lived with sticky WebSockets, hosted on Fly.io. Bundled by tsup. It holds live games in memory (persisting moves to `moves` arrives with accounts in Phase 1b) and settles real-money games through `apps/game/src/settle.ts`.
- **Rules engine**: `chess.js`, called only from `packages/shared/src/chess.ts` (the client uses it for optimistic UI, the server as the authority).
- **Backend / DB / Auth**: Supabase: Postgres, Auth (email + OAuth, 2FA required for withdrawals), RLS, `pg_cron` for sweeps. Realtime is for lobby and presence only, **never** for moves.
- **Payments**: a processor that approves skill gaming (Paysafe / Nuvei / Worldpay, still to decide). Processor webhooks are the source of truth for deposits.
- **KYC**: Persona or Veriff (to decide). **Geolocation**: IP + device checks at MVP, GeoComply later.
- **Anti-cheat**: Stockfish workers analyse finished paid games (Phase 4).
- **Observability**: Sentry (web + game), PII-scrubbed (Phase 1).

## Repository conventions

**When you change a convention, update this section in the same commit.**

- **Package manager**: `pnpm` (pinned in `packageManager`; `corepack enable` installs it). Reject other lockfiles.
- **Formatting**: 4 spaces, print width 100, Prettier (`.prettierrc.json`) + `.editorconfig`. `pnpm format` / `pnpm format:check`.
- **TypeScript**: strict plus `noUncheckedIndexedAccess`, from `tsconfig.base.json`. `packages/shared` ships TS source: `apps/web` transpiles it (`transpilePackages`), and `apps/game` bundles it (tsup `noExternal`).
- **DB types**: generated with `supabase gen types typescript --local > packages/shared/src/db.ts`. Never hand-edit it. Until it is generated, Supabase clients stay untyped.
- **WebSocket protocol**: every message is a zod schema in `packages/shared/src/protocol.ts`, validated on BOTH ends. Add the message type there first. Moves carry the client's `ply`, so a stale send is rejected instead of misapplied. Every change goes out as one full `state` snapshot, so a client that reconnects only has to watch the game again.
- **Guest mode (Phase 1a)**: with `ALLOW_GUESTS=1` (on in `apps/game`'s `dev` script, OFF for `start`), a socket may identify as `?guest=<uuid>&name=` instead of a Supabase token. The browser keeps the guest id and name in localStorage (`apps/web/lib/guest.ts`). Guest games are **always practice**: entry fee and prize are display-only, `Lobby` never calls `settle` for a practice room (`check-game-room` proves it), and nothing touches the database. Guest ids are prefixed `guest:` so they can never collide with a real user id.
- **Design system ("Classic Club")**: dark-only. Tokens live in `apps/web/app/globals.css`: felt green background, walnut surfaces (`card`), cream text, **brass** (`primary`) for accents, focus rings and prize amounts, and wine red for errors. **Cormorant Garamond (`font-display`) is for display only**: headings, the wordmark and big prize figures. UI text, clocks and money in rows use Inter with `tabular-nums`. Show whole-dollar amounts without cents through `lib/format.ts` `money()`. The shadcn primitives in `components/ui/` are generated. `sonner.tsx` is hand-edited (no next-themes), and `cn` comes from `@/lib/utils`: the shadcn CLI once resolved it to an unrelated npm package called `cn`, so check its output.
- **Directory shape**:
    - `apps/web/app/`: routes. `/` (landing), `lobby/`, `play/[id]/`. Planned: `(auth)/`, `wallet/`, `api/payments/webhook` (raw-body signature verification).
    - `apps/web/components/`: `lobby/lobby-view.tsx`, `play/play-view.tsx` + `play/board.tsx` (the board loads with `ssr: false`; tap or drag, hints, promotion picker), `site-header.tsx`, `wordmark.tsx`, `ui/` (shadcn).
    - `apps/web/lib/game/`: `socket.ts` (the ONE reconnecting WebSocket; `keep()` re-sends standing subscriptions after a reconnect, and incoming messages are checked with zod), `use-lobby.ts`, `use-game.ts` (optimistic moves, local clock ticking between snapshots), `use-connection.ts`. `lib/format.ts`: money, clocks, result reasons.
    - `apps/web/lib/supabase/`: `client.ts` (browser), `server.ts` (RSC and actions, cookie session), `admin.ts` (service role, `server-only`, webhooks only), `unwrap.ts`.
    - `apps/game/src/`: `server.ts` (Fastify + ws, auth on upgrade), `lobby.ts` (open games, one per user, join starts a Room; ended rooms kept 10 min), `room.ts` (one live game: seats, ply, legality, clocks, resign, first-move abort, disconnect grace; timers are injected so the checks can fake time), `settle.ts` (the ONE caller of `settle_match` / `refund_match`), `auth.ts` (`identify`: Supabase token or guest), `supabase.ts` (service-role client, created lazily so guest mode starts without Supabase).
    - `packages/shared/src/`: `chess.ts`, `protocol.ts`, `money.ts`, `db.ts`.
    - `supabase/migrations/`: SQL. **RLS and its policies ship in the migration that creates the table; no table ships without them.** Money tables are also revoked from `anon` and `authenticated`. The index is in `supabase/migrations/README.md`, and the reasons are in each file's header.
    - `scripts/check-*.mjs`: the gates (see Checks). `docs/decisions/`: the decision log. `docs/roadmap.md`: the phases.
- **Idempotency keys**: derived from the thing being done, never random per attempt. Examples: `settle:<matchId>:pay`, `refund:<matchId>`, the processor event id for deposits. Then a retry is safe.
- **Clocks**: server time only (`performance.now()` in the room). Nothing runs until White's first move (30s to make it, or the game is aborted). Increment is added after each move. A timeout is decided by the server timer, and a move that arrives after zero loses on time even if the timer hasn't fired yet. Clients only tick the display between snapshots.
- **Disconnects / draws / aborts**: a player with no open socket for `DISCONNECT_GRACE_MS` (30s) forfeits (`abandoned`). A second open tab counts as still connected. Details in `room.ts` and `docs/decisions/game-server.md`. Refund behavior lives in SQL (`settle_match` draw branch, `refund_match`). Never improvise a refund in TS.
- **Env vars**: `.env.example` is the authoritative list (tracked through a `!.env.example` exception to the `.env*` ignore). Add a key there in the same commit that reads it. Secrets never go in client bundles, and webhook secrets go in headers, never URLs.
- **Supabase reads**: never `data ?? []`. supabase-js _resolves_ on a failed query, so use `unwrap()` and the error reaches the error boundary and Sentry.
- **Checks** (CI and Husky `pre-push`): `pnpm format:check`, then `pnpm typecheck`, then `pnpm check`, then `pnpm build`. `pnpm check` runs `check-claude-md-size`, `check-rls` (static: every table has RLS and a policy), `check-service-role-imports`, `check-ledger-invariants`, and `check-game-room` (tsx, fake clock: legality, turn, stale ply, mate, clocks, increment, flag, abort, resign, disconnect grace, and that practice rooms never settle). That last one replays deposits, wins, draws, aborts, holds and idempotency, checks that balances sum to zero and that each cached balance matches its entries, and checks that clients can't write money. It uses `SUPABASE_DB_URL` when set (CI runs real `supabase db start`) and otherwise falls back to in-memory PGlite with Supabase's auth schema and roles stubbed. **"Done" means these passed, not that the code looks right.**
- **Commits**: a one-line lowercase subject. Reasoning for non-obvious choices goes in the commit body.
- **Agents**: when you don't know what a change will affect, audit first with up to 3 `Explore` agents, each with a narrow scope, each told to quote `file:line`. Implement in parallel only when the work splits by FILE: migrations, `protocol.ts` and `db.ts` each get a single owner. An agent's report is evidence, not truth, so verify any claim you would act on, and run the checks yourself.

## Self-heal / self-improve rules

1. **Living-doc rule.** A change that alters the stack, a convention, an env var, the directory layout or a money/fairness rule updates `CLAUDE.md` in the **same commit**. Without that, the change is incomplete.
2. **No silent drift.** If the code disagrees with this file, stop and resolve it by fixing one or the other, then carry on.
3. **Decision log.** For a non-obvious choice, put the reasoning in the **commit body**, then add a terse 1-3 line entry to the matching `docs/decisions/*.md` that names the rule and the commit. **Nothing gets appended to this file.**
4. **Keep it loadable.** `wc -c CLAUDE.md` must stay ≤ 35KB (`check-claude-md-size` enforces it). Measure bytes, not lines. Area detail belongs in `docs/decisions/` or next to the code.
5. **Capture surprises.** Vendor quirks and gotchas that apply project-wide go here or in `docs/decisions/`. Personal preferences go to Claude memory.
6. **Money changes are never "small".** Any edit to the ledger, settlement, refunds or money privileges needs new or updated `check-ledger-invariants` cases, a decision entry, and a clear note to the owner in your summary. When you add a check, break the rule on purpose once to prove the check catches it.

## Open questions (intentionally undecided)

- Payment processor (Paysafe / Nuvei / Worldpay) and KYC vendor (Persona / Veriff)
- Launch jurisdictions: the legal review of paid-entry skill contests is pending, and the geo-block list follows from it
- Draw policy: full refund (current, provisional) vs. a reduced rake
- Rake schedule (flat vs. % by stake tier) and which time controls are offered for paid games
- Rating system (Glicko-2?) and matchmaking bands for fair pairing

## Roadmap

**[docs/roadmap.md](docs/roadmap.md)**. Update it when a phase closes.

## Decisions

The decision log lives in `docs/decisions/`. Before you change an area, read its file:

- [Money & ledger](docs/decisions/money-ledger.md): `supabase/migrations/*`, `packages/shared/src/money.ts`, `apps/game/src/settle.ts`
- [Game server](docs/decisions/game-server.md): `apps/game/**`, `packages/shared/src/{chess,protocol}.ts`
- [Anti-cheat](docs/decisions/anti-cheat.md): Stockfish workers, payout holds
- [Compliance & KYC](docs/decisions/compliance-kyc.md): age, KYC and geolocation gates
- [Payments](docs/decisions/payments.md): deposits, withdrawals, processor webhooks
- [Auth & accounts](docs/decisions/auth-accounts.md): `apps/web/lib/supabase/**`, profiles, 2FA
- [Design system & UI](docs/decisions/design-system-ui.md): `apps/web/components/**`, `globals.css`
- [Infra, CI & observability](docs/decisions/infra-tooling.md): `.github/**`, `.husky/**`, `scripts/**`, hosting
