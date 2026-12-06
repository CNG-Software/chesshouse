# Money & ledger

Scope: `supabase/migrations/*` (ledger + money functions), `packages/shared/src/money.ts`, `apps/game/src/settle.ts`, `scripts/check-ledger-invariants.mjs`.

Entries are terse: the rule, then the commit that holds the reasoning.

- **Double-entry, append-only ledger in Postgres.** Each money movement is one `ledger_transactions` row whose entries sum to 0, checked by a deferred trigger at commit. Corrections are reversing transactions, never edits. (initial commit)
- **`balance_cents` is a cache that only `_ledger_post` writes.** `check-ledger-invariants` proves it equals the sum of entries. (initial commit)
- **Money functions are service-role only, lock the match row first, and are idempotent on a caller key.** Reusing a key for a different operation raises `idempotency_key_reused` instead of silently doing nothing. (initial commit)
- **The creator pays at `create_match`, the opponent at `join_match`.** The match is `ready` once both have paid. (initial commit)
- **Draws refund both fees in full, and aborts refund every fee paid. No rake on either.** This is provisional: the draw policy is an open question in CLAUDE.md. (initial commit)
- **An anti-cheat hold (`settle_match` with `p_hold`) records the result but leaves the money in escrow** (status `held`). A later call without the hold pays out. (initial commit)
- **Users with money history cannot be hard-deleted** (wallet FK is `on delete restrict`). Account closure has to be its own process. (initial commit)
