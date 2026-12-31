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
- [x] ~~iOS app shell (Capacitor, live site)~~, replaced by the native app below

## Phase A2: The native iPhone app

- [x] SwiftUI app, iOS 26+: Openings, opening pages, Learn, Drill, Review with trouble spots, stars, Settings (appearance, boards, pieces, sound), haptics, launch king
- [x] Lessons, legal moves, theme and pieces generated from the web's sources; learning rules proven equal to `progress.ts` by parity vectors
- [x] Sign-in with an emailed code and sync through the same tables; review reminders
- [x] Tests: parity vectors and unit tests on Linux in CI; board and core-flow UI tests in Xcode
- [x] UX round: first run with a starter repertoire, Progress tab (removed in v1.05), Search tab, Settings as a sheet, zoom and long-press previews, Learn swipe and scrub, repertoire drill, hide moves while drilling, Spotlight, share after a perfect drill
- [ ] Owner: Supabase email templates carry `{{ .Token }}`, custom SMTP; run it on the iPhone; two-device sync test with the website
- [x] Explore: arrived as the Analysis tab in v1.08
- [ ] Home-screen widget with the due count (owner deferred it)
- [x] Your games (Chess.com): holes in the learner's own games become trouble spots, on the web and the iPhone
- [x] Your games: the game list and a board replay of each game
- [x] Your games: the whole history in pages, Lichess opening names, and best moves from Lichess cloud evaluations
- [x] Games is its own section on both apps, with the record, a board on each row and an evaluation graph; the iPhone's Progress tab is gone
- [ ] Owner: written OK from Chess.com (legal@chess.com), then turn on `NEXT_PUBLIC_CHESSCOM_GAMES`; set `CHESSCOM_CONTACT`
- [ ] Paid Apple account: home-screen widget (App Group), Sign in with Apple, App Store (account deletion, privacy policy and labels)
- [ ] Real-device check after deploy: Android install, iPhone Add to Home Screen (full screen, header clear of the status bar), offline drill
- [ ] CI green on GitHub (no database step any more)

## Phase B: Owner review and polish

Review every explanation (start with the lines flagged in the pivot summary), adjust the look and copy, and add or swap openings.

## Phase C: Accounts

- [x] Optional sign-in with an emailed 6-digit code, the same on the web and the iPhone (Supabase Auth, client-side; pages stay static)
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
- Opening puzzles: built in v1.06, removed in v1.07 at the owner's request (recoverable from `78787df`)
- [x] Analysis board that reads a diagram from a picture, on the web and the iPhone (v1.08; replaces Explore)
- Sidelines: what to do when the opponent leaves the book early
- Whole-game analysis: Lichess's cloud covers only about the first 8-10 moves of an ordinary game, so anything past the opening needs an engine. Decide the licence first: Stockfish is GPL-3.0, and the Lichess explorer API has its own terms.
