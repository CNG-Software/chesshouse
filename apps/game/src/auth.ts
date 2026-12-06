// Verifies the Supabase access token a browser presents when opening a socket.
import { admin } from "./supabase";

export async function userIdFromToken(token: string | undefined): Promise<string | null> {
    if (!token) return null;
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) return null;
    return data.user.id;
}
