# Auth & accounts

Scope: `apps/web/lib/{account,progress-sync}.ts`, `apps/web/lib/supabase/**`, `apps/web/app/{sign-in,auth}/**`, `supabase/**`, `scripts/check-rls.ts`.

- **Sign-in is optional (owner's choice).** Guests use the whole site; signing in only adds "your progress on every device". Without the `NEXT_PUBLIC_SUPABASE_*` env vars the site is guest-only and behaves exactly as before accounts. (accounts commit)
- **Email magic link only, for now.** No passwords to store or reset. Google sign-in is an open question: it needs a Google Cloud OAuth client. (accounts commit)
- **Auth runs in the browser (PKCE), with no server sessions or middleware,** so every page stays statically generated. `/auth/callback` exchanges the code once (React's dev double-effect shares one attempt). The link must be opened in the browser that asked for it, because the PKCE verifier lives there. (accounts commit)
- **The Supabase client is imported lazily** (`getSupabase()`), so guests never download it. (accounts commit)
- **Local-first sync.** localStorage stays what the UI reads. While signed in, each change is pushed (batched after 800ms, retried every 10s and when the browser comes back online). On sign-in, account and browser progress merge per line: the review schedule comes from whichever side drilled the line last, a line learned on either side stays learned, and lines on only one side are kept. Sign-out keeps the browser's copy. (accounts commit)
- **Gotcha: a shared browser.** If two people sign in one after the other on the same browser, the second account receives the first person's browser progress in the merge. Acceptable for now; revisit if it's reported. (accounts commit)
- **RLS on every table, own rows only, and no service-role key anywhere.** `check-rls` applies the migrations to PGlite with a stub `auth` schema and proves it, with mutation tests. (accounts commit)
- **The earlier money-era auth (profiles plus a wallet trigger, the service-role client) was removed in the pivot.** It's recoverable from commit `9804e55` if it's ever needed. (pivot commit)
- **Starred openings sync on the learner row** (`learner.repertoire` jsonb, migration `20261211000000_repertoire.sql`), covered by the same own-rows RLS. `check-rls` asserts one user can't change another's repertoire. (repertoire commit)
- **Trouble spots sync on the line row** (`line_progress.trouble` jsonb, migration `20261216000000_trouble.sql`), covered by the existing own-rows RLS. A merge keeps the side whose `trouble.at` is later, whole, so a spot resolved on one device stays resolved. (trouble spots commit)
