# Migrations

One line per migration. The full reasoning lives in each file's header comment.

| #    | File            | What                                                                                                                                                                |
| ---- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0001 | `0001_core.sql` | profiles, double-entry ledger (append-only), matches, moves; `record_deposit` / `create_match` / `join_match` / `settle_match` / `refund_match` (service_role only) |

Rules: RLS and its policies ship in the migration that creates the table. Money tables are read-only to clients. Any migration that touches money also updates `scripts/check-ledger-invariants.mjs`.
