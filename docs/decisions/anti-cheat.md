# Anti-cheat

Scope: Stockfish analysis workers, `fair_play_reports` (Phase 4), payout holds.

- **A suspected cheat holds the payout rather than reversing it after the fact.** `settle_match(p_hold := true)` keeps the money in escrow until review. (initial commit)
