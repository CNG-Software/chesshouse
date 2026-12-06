# Auth & accounts

Scope: `apps/web/app/(auth)/**`, `apps/web/lib/supabase/**`, profiles.

- **A new auth user gets a profile and an empty wallet from a trigger** (`_on_auth_user_created`), so a wallet can never be missing. (initial commit)
- **Clients may update only their own `username`.** It's a column-level grant on top of RLS. (initial commit)
- **The service-role client (`lib/supabase/admin.ts`) is `server-only`**, and `check-service-role-imports` keeps it out of `"use client"` files. (initial commit)
