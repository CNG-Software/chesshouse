"use client";

// THE auth module: who is signed in, sign in by email link, sign out. Pages are static, so
// everything here runs in the browser. Progress sync listens through onUserChange.
import { useSyncExternalStore } from "react";
import { accountsEnabled, getSupabase } from "./supabase/client";

export type Account =
    | { status: "disabled" } // no Supabase configured: guest-only site
    | { status: "loading" }
    | { status: "guest" }
    | { status: "signed-in"; id: string; email: string };

const DISABLED: Account = { status: "disabled" };
const LOADING: Account = { status: "loading" };

let current: Account = accountsEnabled ? LOADING : DISABLED;
let started = false;
const listeners = new Set<() => void>();
const userListeners = new Set<(id: string | null) => void>();

function set(next: Account) {
    const prevId = current.status === "signed-in" ? current.id : null;
    const nextId = next.status === "signed-in" ? next.id : null;
    current = next;
    for (const l of listeners) l();
    if (prevId !== nextId) for (const l of userListeners) l(nextId);
}

function start() {
    if (started) return;
    started = true;
    const sb = getSupabase();
    if (!sb) return;
    void sb.then((client) =>
        client.auth.onAuthStateChange((_event, session) => {
            const u = session?.user;
            // Token refreshes re-fire this; only a different user counts as a change.
            if (u && current.status === "signed-in" && current.id === u.id) return;
            set(u ? { status: "signed-in", id: u.id, email: u.email ?? "" } : { status: "guest" });
        }),
    );
}

// Called with the user id on sign-in (and on load when already signed in), null on sign-out.
export function onUserChange(listener: (id: string | null) => void): () => void {
    userListeners.add(listener);
    start();
    if (current.status === "signed-in") listener(current.id);
    return () => userListeners.delete(listener);
}

export function useAccount(): Account {
    return useSyncExternalStore(
        (l) => {
            listeners.add(l);
            start();
            return () => listeners.delete(l);
        },
        () => current,
        () => (accountsEnabled ? LOADING : DISABLED),
    );
}

export async function sendSignInLink(email: string, next: string): Promise<string | null> {
    const client = await getSupabase();
    if (!client) return "Accounts are not set up on this site.";
    const redirect = new URL("/auth/callback", window.location.origin);
    redirect.searchParams.set("next", next);
    const { error } = await client.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirect.toString() },
    });
    return error ? error.message : null;
}

// Finishes a magic-link sign-in. Returns an error message, or null when signed in.
export async function completeSignIn(code: string): Promise<string | null> {
    const client = await getSupabase();
    if (!client) return "Accounts are not set up on this site.";
    const { error } = await client.auth.exchangeCodeForSession(code);
    return error ? error.message : null;
}

export async function signOut(): Promise<void> {
    const client = await getSupabase();
    await client?.auth.signOut();
}
