# Roadmap

Update this file when a phase closes. Each phase lists what "done" means.

History: Chesshouse began as a real-money head-to-head chess platform (Phase 0 and Phase 1a, last commit `9804e55`). The owner pivoted it to an openings trainer, and that work is recoverable from git.

## Phase A: The trainer (current)

- [x] Content pipeline: annotated PGN → typed lessons, Lichess catalog (CC0), `check-openings` with mutation tests
- [x] 14 openings, 42 lines: 8 for White (incl. Vienna Game, Alapin Sicilian), 4 against 1.e4, 2 against 1.d4
- [x] Learn (guided walkthrough), Drill (from memory), Review (FSRS spaced repetition), Explore (catalog + board)
- [x] Progress in localStorage through `lib/progress.ts`; `check-progress`
- [x] Browser playthrough at desktop width and 375px
- [ ] CI green on GitHub (no database step any more)

## Phase B: Owner review and polish

Review every explanation (start with the lines flagged in the pivot summary), adjust the look and copy, and add or swap openings.

## Phase C: Accounts

Supabase auth (email + OAuth), a `progress` table with RLS (one row per user and line), and a one-time import of localStorage progress on first sign-in. Only `lib/progress.ts` changes its storage.

## Phase D: Depth

- More openings and lines, and a "my repertoire" builder (pick your White, your vs 1.e4 and your vs 1.d4)
- Sidelines: what to do when the opponent leaves the book early
- Move statistics or engine evaluation. Decide the licence first: Stockfish is GPL-3.0, and the Lichess explorer API has its own terms.
