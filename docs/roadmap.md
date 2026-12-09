# Roadmap

Update this file when a phase closes. Each phase lists what "done" means.

## Phase 0: Foundation (done)

- [x] Monorepo: `apps/web`, `apps/game`, `packages/shared`, `supabase/`
- [x] CLAUDE.md, docs/decisions, this roadmap
- [x] `0001_core.sql`: profiles, double-entry ledger, matches, moves, money functions
- [x] Checks: ledger invariants, RLS, service-role imports, CLAUDE.md size
- [x] CI + pre-push hook
- [x] First push
- [ ] CI green against real Supabase (`supabase db start`): check the Actions tab
- [ ] Supabase project created; `db.ts` generated (moves to Phase 1b)

## Phase 1a: See it (current)

- [x] Classic Club design system, landing page, lobby, play page (desktop and 375px)
- [x] Guest identities (`ALLOW_GUESTS=1`), practice games only
- [x] Authoritative game server: lobby, clocks + increment, flag, resign, first-move abort, disconnect grace
- [x] `check-game-room` (fake clock), plus a browser playthrough (tap and drag, mate, resign)
- [ ] Owner review of the look, then adjust tokens and copy

## Phase 1b: Accounts

Supabase auth (email + OAuth) replaces guests for anything beyond practice, games and moves are persisted, PGN export, game history, rematch.

## Phase 2: Paid matches (sandbox processor)

Wallet page, deposits through the processor sandbox and webhook into `record_deposit`, create/join paid matches, settlement from `apps/game/src/settle.ts`, ledger history UI.

## Phase 3: Compliance

KYC vendor, age check, geolocation gate inside `create_match`/`join_match`, withdrawals with 2FA.

## Phase 4: Anti-cheat

Stockfish analysis workers, `fair_play_reports`, payout holds (`settle_match` with `p_hold`), review queue and release.

## Phase 5: Launch hardening

Load tests (k6) on the game server, incident runbook, legal sign-off per jurisdiction.
