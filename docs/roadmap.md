# Roadmap

Update this file when a phase closes. Each phase lists what "done" means.

## Phase 0: Foundation (current)

- [x] Monorepo: `apps/web`, `apps/game`, `packages/shared`, `supabase/`
- [x] CLAUDE.md, docs/decisions, this roadmap
- [x] `0001_core.sql`: profiles, double-entry ledger, matches, moves, money functions
- [x] Checks: ledger invariants, RLS, service-role imports, CLAUDE.md size
- [x] CI + pre-push hook
- [ ] First push with CI passing against real Supabase (`supabase db start`)
- [ ] Supabase project created; `db.ts` generated

## Phase 1: Free play

Auth (email + OAuth), lobby, matchmaking, authoritative game server (clocks, disconnect grace, resign), moves persisted, PGN export. No money.

## Phase 2: Paid matches (sandbox processor)

Wallet page, deposits through the processor sandbox and webhook into `record_deposit`, create/join paid matches, settlement from `apps/game/src/settle.ts`, ledger history UI.

## Phase 3: Compliance

KYC vendor, age check, geolocation gate inside `create_match`/`join_match`, withdrawals with 2FA.

## Phase 4: Anti-cheat

Stockfish analysis workers, `fair_play_reports`, payout holds (`settle_match` with `p_hold`), review queue and release.

## Phase 5: Launch hardening

Load tests (k6) on the game server, incident runbook, legal sign-off per jurisdiction.
