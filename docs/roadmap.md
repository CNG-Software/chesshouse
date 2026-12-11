# Roadmap

Update this file when a phase closes. Each phase lists what "done" means.

History: Chesshouse began as a real-money head-to-head chess platform (Phase 0 and Phase 1a, last commit `9804e55`). The owner pivoted it to an openings trainer, and that work is recoverable from git.

## Phase A: The trainer (current)

- [x] Content pipeline: annotated PGN → typed lessons, Lichess catalog (CC0), `check-openings` with mutation tests
- [x] 22 openings, 66 lines: 10 for White, 6 against 1.e4, 6 against 1.d4
- [x] Learn (guided walkthrough), Drill (from memory), Review (FSRS spaced repetition), Explore (catalog + board)
- [x] Progress in localStorage through `lib/progress.ts`; `check-progress`
- [x] Browser playthrough at desktop width and 375px
- [ ] CI green on GitHub (no database step any more)

## Phase B: Owner review and polish

Review every explanation (start with the lines flagged in the pivot summary), adjust the look and copy, and add or swap openings.

## Phase C: Accounts

- [x] Optional email-link sign-in (Supabase Auth, PKCE, client-side; pages stay static)
- [x] `line_progress` + `learner` tables with RLS; `check-rls` proves own-rows-only on PGlite
- [x] Local-first sync with a per-line merge on sign-in
- [ ] Hosted project created, migration pushed, two-device test passed
- [ ] Google sign-in (open question)

## Phase D: Depth

- [x] "My repertoire": star openings into three slots (White, vs 1.e4, vs 1.d4), synced when signed in
- [x] Repertoire drill (`/review/repertoire`): the opponent picks one of your starred lines; you recognise it
- More openings, in waves of about 8 (full lessons for the ~40 most-played openings; each wave audited with `pnpm audit:theory` and reviewed by the owner):
    - [x] Wave 1: Petrov's, Pirc, Queen's Gambit Declined, Slav, Grünfeld, Dutch, Catalan, Réti
    - [ ] Wave 2 onward: pick from Alekhine, Modern, Philidor, Semi-Slav, Queen's Indian, Benoni, Benko, Bogo-Indian, King's Indian Attack, Bird, King's Gambit, Evans Gambit, Smith-Morra, Two Knights
    - [x] Review pages fetch lessons on demand, so the page size doesn't grow with the catalog
- Sidelines: what to do when the opponent leaves the book early
- Move statistics or engine evaluation. Decide the licence first: Stockfish is GPL-3.0, and the Lichess explorer API has its own terms.
