# Opening puzzles

`puzzles.tsv` is chosen by `pnpm puzzles` (`scripts/fetch-puzzles.ts`) from the Lichess puzzle
database. Don't edit it by hand.

- **Source:** <https://database.lichess.org/lichess_db_puzzle.csv.zst>, the file of Tue, 01 Dec 2026 20:55:29 GMT (6217718 puzzles).
- **Licence:** CC0 1.0, public domain (<https://database.lichess.org/#puzzles>). The sentences that
  name each puzzle's idea are our own (`src/puzzle-themes.ts`).
- **Filter:** rating 600-2000, rating deviation at most 100, popularity at least 90, at least
  500 plays, starting by move 15, 1 to 4 learner moves, the learner's side to play. An opening
  that is short of puzzles relaxes this step by step (`FILTERS` in the script).
- **Levels:** easy below 1200, medium below 1600, hard to 2000; 10 of each for every opening.
- **Columns:** `fen` is the position before the opponent's move, and `moves` starts with that move.
  `themes` are Lichess's own names.
- **Ids are kept.** Learners' progress is stored by puzzle id, so a later run keeps every puzzle
  that still builds and only fills gaps.
