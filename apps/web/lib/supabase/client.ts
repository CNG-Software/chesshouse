// The browser's Supabase client (publishable key; every query is limited by row-level security).
// Loaded lazily so guests never download it, and absent entirely when the env vars are unset:
// then the site runs guest-only, exactly as before accounts (docs/decisions/auth-accounts.md).
import type { SupabaseClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const accountsEnabled = Boolean(URL && KEY);

let client: Promise<SupabaseClient> | null = null;

export function getSupabase(): Promise<SupabaseClient> | null {
    if (!accountsEnabled || typeof window === "undefined") return null;
    client ??= import("@supabase/supabase-js").then(({ createClient }) =>
        createClient(URL!, KEY!, {
            auth: {
                flowType: "pkce", // the magic link returns a code; /auth/callback exchanges it
                detectSessionInUrl: false, // only /auth/callback reads the code
                persistSession: true,
                autoRefreshToken: true,
            },
        }),
    );
    return client;
}
