"use client";

// THE auth module: who is signed in, sign in with an emailed 6-digit code, sign out. Pages are
// static, so everything here runs in the browser. Progress sync listens through onUserChange.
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

// The emailed code's length, the same on the iPhone. The Supabase project's Email OTP Length
// must match.
export const CODE_LENGTH = 6;

// Emails a one-time code. The first sign-in creates the account. Returns an error message, or
// null when sent.
export async function sendSignInCode(email: string): Promise<string | null> {
    const client = await getSupabase();
    if (!client) return "Accounts are not set up on this site.";
    const { error } = await client.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: true },
    });
    return error ? messageFor(error) : null;
}

// Checks the code from the email. Returns an error message, or null when signed in (the auth
// listener above then updates useAccount and starts sync).
export async function verifySignInCode(email: string, code: string): Promise<string | null> {
    const client = await getSupabase();
    if (!client) return "Accounts are not set up on this site.";
    const token = code.replace(/\D/g, "");
    if (token.length !== CODE_LENGTH) return "Enter the 6-digit code from the email.";
    const { error } = await client.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    return error ? messageFor(error) : null;
}

// Plain sentences instead of SDK errors, in the same words as the iPhone app (Account.swift).
function messageFor(error: { message: string; code?: string; status?: number }): string {
    switch (error.code) {
        case "otp_expired":
        case "invalid_credentials":
            return "That code is wrong or has expired. Check the email or send a new code.";
        case "over_email_send_rate_limit":
        case "over_request_rate_limit":
            return "Too many tries. Wait a minute, then try again.";
        case "validation_failed":
        case "email_address_invalid":
            return "Enter a valid email address.";
        case "signup_disabled":
        case "otp_disabled":
        case "email_provider_disabled":
            return "Sign-in by email isn't available right now.";
    }
    if (error.status === 429) return "Too many tries. Wait a minute, then try again.";
    // supabase-js reports a failed fetch (offline, DNS, CORS) as status 0.
    if (!error.status) {
        return typeof navigator !== "undefined" && !navigator.onLine
            ? "You're offline. Check your connection and try again."
            : "Couldn't reach the server. Try again in a moment.";
    }
    return error.message.trim() || "Something went wrong. Try again.";
}

export async function signOut(): Promise<void> {
    const client = await getSupabase();
    await client?.auth.signOut();
}
