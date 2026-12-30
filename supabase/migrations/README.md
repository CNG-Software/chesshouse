# Migrations

One line per migration. The full reasoning lives in each file's header comment. Apply to the
linked hosted project with `pnpm dlx supabase db push`.

| File                              | What                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `20261210000000_progress.sql`     | `line_progress` (one row per user and line) and `learner`; RLS: own rows only                           |
| `20261211000000_repertoire.sql`   | `learner.repertoire` jsonb: the starred openings                                                        |
| `20261216000000_trouble.sql`      | `line_progress.trouble` jsonb: the line's trouble spots                                                 |
| `20261223000000_chesscom.sql`     | `learner.chesscom` jsonb: the linked Chess.com account; a trigger keeps a stale push from regressing it |
| `20261226000000_puzzles.sql`      | `puzzle_progress` (one row per user and tried puzzle); dropped below                                    |
| `20261230000000_drop_puzzles.sql` | drops `puzzle_progress`: opening puzzles were removed in v1.07                                          |

Rules: RLS and its policies ship in the migration that creates the table. `pnpm check` runs
`check-rls`, which applies every migration to an in-memory Postgres and proves the policies.
