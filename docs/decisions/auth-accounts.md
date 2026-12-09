# Auth & accounts

Scope: future `apps/web/app/(auth)/**`, `apps/web/lib/supabase/**`.

- **No accounts yet (owner's choice).** Progress lives in the browser through `apps/web/lib/progress.ts`. Supabase auth and a `progress` table with RLS arrive in Phase C, and only that module's storage changes. (pivot commit)
- **The earlier money-era auth (profiles plus a wallet trigger, the service-role client) was removed in the pivot.** It's recoverable from commit `9804e55` if it's ever needed. (pivot commit)
