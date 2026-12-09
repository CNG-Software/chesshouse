// Who is on the other end of a socket.
//   ?token=<supabase access token>        -> a real account
//   ?guest=<uuid>&name=<display name>     -> a guest, ONLY when ALLOW_GUESTS=1
// Guests can play practice games only; they never touch money or the database.
import { getAdmin, supabaseConfigured } from "./supabase";

export type Identity = { userId: string; name: string; guest: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function guestsAllowed(): boolean {
    return process.env.ALLOW_GUESTS === "1";
}

// Letters, digits, space, _ and -, 2-20 chars. Anything else is stripped.
export function cleanName(raw: string | null): string | null {
    const name = (raw ?? "")
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .trim()
        .slice(0, 20);
    return name.length >= 2 ? name : null;
}

export async function identify(url: URL): Promise<Identity | null> {
    const token = url.searchParams.get("token");
    if (token && supabaseConfigured()) {
        const { data, error } = await getAdmin().auth.getUser(token);
        if (error || !data.user) return null;
        const name = cleanName(data.user.email?.split("@")[0] ?? null) ?? "Player";
        return { userId: data.user.id, name, guest: false };
    }
    if (guestsAllowed()) {
        const guestId = url.searchParams.get("guest");
        const name = cleanName(url.searchParams.get("name"));
        if (guestId && UUID.test(guestId) && name) {
            return { userId: `guest:${guestId}`, name, guest: true };
        }
    }
    return null;
}
