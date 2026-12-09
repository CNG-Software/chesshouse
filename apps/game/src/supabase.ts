// Service-role client. This process is trusted: it owns game results and calls settlement.
// Created on first use, so the server can boot without Supabase in guest mode (ALLOW_GUESTS=1).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function supabaseConfigured(): boolean {
    return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getAdmin(): SupabaseClient {
    if (client) return client;
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
        throw new Error(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (see .env.example)",
        );
    }
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return client;
}
