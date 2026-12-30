-- Opening puzzles were removed in v1.07 (docs/decisions/learning.md), so nothing reads or writes
-- this table any more. Dropping it deletes every saved puzzle result, with its policies and grants.
-- Line progress, the repertoire and the Chess.com link live in other tables and aren't touched.

drop table if exists public.puzzle_progress;
