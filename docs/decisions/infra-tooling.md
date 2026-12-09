# Infra, CI & observability

Scope: `.github/**`, `.husky/**`, `scripts/**`, hosting, Sentry.

- **Supabase hybrid.** Supabase covers the database, auth, RLS and cron. A separate long-lived Node WebSocket server (Fly.io) runs games, because Edge Functions can't hold clocks and Realtime can't validate moves. (initial commit)
- **`check-ledger-invariants` runs against real Supabase in CI** (`supabase db start`, `REQUIRE_DB=1`). Locally it falls back to PGlite with the auth schema and roles stubbed, so it works without Docker. (initial commit)
- **The check was mutation-tested when written.** Granting clients `record_deposit` failed it, and so did an unbalanced settlement. If you weaken a check, repeat that test. (initial commit)
- **`react-chessboard` (MIT) over `chessground` (GPL-3.0).** A GPL dependency would force us to open-source the web app. (Phase 1a commit)
- **Root `package.json` is `"type": "module"`.** tsx compiles `scripts/*.ts` as CommonJS otherwise, and top-level await fails. (Phase 1a commit)
- **TypeScript 7 doesn't narrow `"error" in r` on `as const` unions.** Results carry an explicit `ok: true | false`, and callers check `!r.ok`. (Phase 1a commit)
