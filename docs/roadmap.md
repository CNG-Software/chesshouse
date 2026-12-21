# Roadmap

Update this file when a phase closes. Each phase lists what "done" means.

History: Chesshouse began as a real-money head-to-head chess platform (Phase 0 and Phase 1a, last commit `9804e55`). The owner pivoted it to an openings trainer, and that work is recoverable from git.

## Phase A: The trainer (current)

- [x] Content pipeline: annotated PGN → typed lessons, Lichess catalog (CC0), `check-openings` with mutation tests
- [x] 40 openings, 156 lines (131 main lines and 25 sidelines): 18 for White, 10 against 1.e4, 12 against 1.d4
- [x] Learn (guided walkthrough), Drill (from memory), Review (FSRS spaced repetition), Explore (catalog + board)
- [x] Progress in localStorage through `lib/progress.ts`; `check-progress`
- [x] Browser playthrough at desktop width and 375px
- [x] Phones: bottom tab bar, lesson screens that fit one screen, 44px tap targets
- [x] Installable PWA: manifest, icons, offline for visited pages and starred openings
- [x] iOS app shell (Capacitor, live site), builds and runs in the simulator
- [ ] iOS app on the owner's iPhone (free Apple ID); sign-in inside the app (6-digit code or universal links); App Store needs: paid account, account deletion, privacy policy and labels, native features (guideline 4.2)
- [ ] Real-device check after deploy: Android install, iPhone Add to Home Screen (full screen, header clear of the status bar), offline drill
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
- [x] Trouble spots: missed moves are tracked per line, listed on Review and practised in short drills (`?from=`)
- More openings, in waves of about 8 (full lessons for the ~40 most-played openings; each wave audited with `pnpm audit:theory` and reviewed by the owner):
    - [x] Wave 1: Petrov's, Pirc, Queen's Gambit Declined, Slav, Grünfeld, Dutch, Catalan, Réti
    - [x] Waves 2-4 together (multi-agent, each file checked against the board by a second agent): Alekhine, Modern, Philidor, Two Knights (as Black), Semi-Slav, Queen's Indian, Benoni, Bogo-Indian, Benko Gambit, Queen's Gambit Accepted, King's Indian Attack, Bird, Four Knights, King's Gambit, Trompowsky, Colle, Smith-Morra Gambit, Evans Gambit
    - [x] Search on the Openings page
    - [x] Sideline lessons, pilot: 8 most-played openings ("If your opponent leaves the book"; `[Kind "sideline"]`)
    - [ ] Sideline lessons for the other 32 openings, after the owner reviews the pilot
    - [x] Review pages fetch lessons on demand, so the page size doesn't grow with the catalog
- Sidelines: what to do when the opponent leaves the book early
- Move statistics or engine evaluation. Decide the licence first: Stockfish is GPL-3.0, and the Lichess explorer API has its own terms.
