# Content: openings, lines and explanations

Scope: `packages/openings/**`, `scripts/check-openings.ts`.

## Sources and licences

- **Names come from `lichess-org/chess-openings` (CC0-1.0).** The TSVs are copied into `packages/openings/data/lichess/`. To refresh them, download `a.tsv`–`e.tsv` again and run `pnpm check`. (pivot commit)
- **Every explanation is our own writing.** Don't paste annotations from books, courses or other sites: they are copyrighted, even when the moves aren't. (pivot commit)

## File format (one PGN file per opening)

- **File:** `packages/openings/content/<slug>.pgn`. The file name is the URL slug, in kebab-case.
- **Each game in the file is one line** (a lesson). The **first game** carries the opening's tags:
    - `[Opening "Caro-Kann Defense"]`: the display name, spelled the American way like Lichess.
    - `[Side "white"|"black"]`: the side the learner plays.
    - `[Level "beginner"|"intermediate"]`
    - `[Order "n"]`: the catalog sort position.
    - `[Family "A | B"]`: one or more Lichess name prefixes. Each line must pass through a catalog position whose name starts with one of them. This catches a typo that wanders into another opening.
    - `[Summary "..."]`: two sentences on what the opening is about.
    - `[Ideas "a | b | c"]`: 3–5 key ideas, separated by `|`.
- **Every game carries:**
    - `[Line "..."]`: the line's name. Its slug becomes the line id and must be unique.
    - `[Plans "..."]`: one to three sentences on what to do after the line ends.
- **A `{comment}` before move 1** is the line's intro, one sentence.
- **Moves:** main line only. Variations `( ... )` are rejected, so make a separate line instead. A line is 4+ plies, usually 8–14 moves each side, and must **end on the learner's move**.
- **Comments:**
    - Every learner move needs a `{comment}` right after it.
    - Opponent moves get one when it helps, usually a short "what Black wants".
    - If an earlier line in the same file already explained the same move from the same position, you may leave it out, and the comment is inherited.
- **Arrows and highlights:** `[%cal Ge2e4,Rd7d5]` and `[%csl Gf7]` inside a comment. Colours are G (good, our idea), R (threat or danger), Y and B. Use them sparingly: one or two per move, only where they make the idea clearer.

## Sidelines

- **A sideline is a short lesson for an early deviation by the opponent**, appended as a game with `[Kind "sideline"]` (no tag means a main line). Existing games are never reordered or renamed, so saved progress keeps its line ids. (sidelines commit)
- **At most 12 learner moves (aim for 3–6), ending where the learner has a clear plan.** The build derives `branchPly`, the first ply where the sideline leaves every main line, and fails a sideline that never leaves them, leaves on the learner's own move, only continues a main line past its last move, or repeats another sideline's moves. In the audit, a sideline's own `[Family]` exempts learner moves only up to the branch. The first game must be a main line: it defines the opening and its thumbnail. (sidelines commit)
- **A sideline may carry its own `[Family]`** when it leaves the opening before its defining position (1.e4 e5 2.Nf3 d6 never reaches the Italian; it's a Philidor), so the family check still catches typos. Main lines other than the first may not. (sidelines commit)
- **Chosen from master games:** at each opponent move in the main lines' first ~8 plies, the replies with 5%+ share or 300+ games that no line covers, 2–3 per opening, skipping deviations that are simply another opening taught in full from the same side. In the audit, the branch move is exempt from the 10% reply rule if it has 3%+ share or 300+ games. (sidelines commit)

## Writing style

- Say **why**, not just what. One to three short sentences. Name the square, the piece and the plan ("the knight heads for g3 to support a kingside attack").
- Write for a club player who knows the rules but not the theory. Avoid jargon or explain it ("a fianchetto: the bishop goes to g2 behind its pawn").
- Be honest about trade-offs: "Black gives up the centre for now, but gets quick development."
- Stick to modern, mainstream theory. No traps-only lines, and nothing a strong player would call dubious without saying so.

## Derived data (don't type it in)

- Each line's full Lichess name is the **deepest catalog position** the line reaches, matched by position, so transpositions count.
- `against` (e4, d4 or other) comes from White's first move in the first line.
- `familyPly` is the first ply where a line reaches a position named after its `[Family]` (3.Bc4 for the Italian). The first line's `familyPly` gives the opening's key position for thumbnails.

## Gates

- `pnpm check` runs `check-openings`. Its checks:
    - every move is legal
    - tags are present and valid
    - arrows are well formed
    - learner moves are explained
    - each line stays inside its `[Family]`
- It also breaks a copy of the content on purpose, once for each rule, and confirms each breakage is reported. (pivot commit)
- **The parser drops a malformed `[%cal ...]` into a raw key** instead of failing. The build rejects any unknown annotation key, so a typo can't silently lose an arrow. (pivot commit)
- **The mutation tests always break `italian-game.pgn`.** They used to break whichever file sorted first, and once `alapin-sicilian.pgn` sorted first, the "wrong family" test stopped catching anything. The wrong family is now "Grob Opening", which no lesson can pass through. (vienna/alapin commit)
- **Theory is checked against the Lichess Masters database** (`pnpm audit:theory`, manual, needs network; results cached in `.cache/`). Learner moves need 20+ master games, a top-3 rank and a score within 8 points of the main move; opponent replies should be 10%+ of master games. A flagged move is fixed, or kept with a second reputable source (Wikipedia, 365chess, chessgames.com) recorded under "Resolutions" in `docs/content-audit.md`. The Lichess online-games explorer now needs a login, so it isn't used. (audit commit)
- **No ECO codes.** The owner dropped them: the codes mean nothing to learners. The build ignores the TSV's ECO column, and lessons, summaries, the catalog and Explore show names only. (wave 1 commit)
- **Every new lesson gets a second, independent review against the board.** Writers and reviewers are separate agents. The reviewer sees only the file and a printout of the board after every move, checks each concrete claim ("attacks", "pins", "opens the file"), and fixes the wording without changing moves. In wave 1, about 1 in 7 lines had a claim that misdescribed the board. (waves 2-4 commit)
- **Puzzles come from the Lichess puzzle database (CC0), vendored as a small chosen file.** Each carries its solution, so no engine is needed. Only the opening's own side, 10 per level, well-played and popular ones, chosen repeatably. A refresh keeps every existing id, because progress is stored by id. (v1.06, opening puzzles)
- **A puzzle's text is one sentence of ours about its theme**, not an explanation of each move: 1,200 hand-written explanations would never be checked properly. Puzzles whose only themes are size or phase tags aren't chosen. (v1.06, opening puzzles)
- **Any checkmate is accepted on the last move**, as on Lichess, whose solutions list only one. The build lists them all (`mates`), so the iPhone still judges nothing. (v1.06, opening puzzles)
- **The database file is a chain of zstd frames behind skippable ones.** Node's stream decompressor stops after the first, silently; `scripts/fetch-puzzles.ts` reads frame by frame and fails on a short download. (v1.06, opening puzzles)
