// Service-role client. This process is trusted: it owns game results and calls settlement.
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (see .env.example)");
}

export const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
});
