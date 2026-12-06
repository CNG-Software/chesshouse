// Server client for RSC / server actions / route handlers, using the user's cookie session.
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
    const cookieStore = await cookies();
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll: () => cookieStore.getAll(),
                setAll: (toSet) => {
                    try {
                        for (const { name, value, options } of toSet) {
                            cookieStore.set(name, value, options);
                        }
                    } catch {
                        // Called from a Server Component, where cookies are read-only.
                        // Middleware refreshes the session instead.
                    }
                },
            },
        },
    );
}
