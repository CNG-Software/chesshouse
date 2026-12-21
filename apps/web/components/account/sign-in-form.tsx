"use client";

// Email-link sign-in. Progress already in this browser is kept and merged into the account.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendSignInLink, useAccount } from "@/lib/account";
import { isNativeApp } from "@/lib/native";

// Only same-site paths, so the link can't be used to send people elsewhere.
export function safeNext(raw: string | null): string {
    return raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
}

export function SignInForm() {
    const account = useAccount();
    const [email, setEmail] = useState("");
    const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
    const [error, setError] = useState<string | null>(null);
    const [next, setNext] = useState("/");
    // Inside the iOS app the email link opens Safari, which can't finish this app's sign-in.
    const [native, setNative] = useState(false);

    useEffect(() => {
        setNext(safeNext(new URLSearchParams(window.location.search).get("next")));
        setNative(isNativeApp());
    }, []);

    if (native && account.status !== "signed-in") {
        return (
            <p className="mt-8 text-muted-foreground">
                Signing in isn&apos;t available in the iPhone app yet. Your progress is saved on
                this phone.
            </p>
        );
    }

    if (account.status === "disabled") {
        return (
            <p className="mt-8 text-muted-foreground">
                Accounts aren&apos;t switched on for this site yet. Your progress is saved in this
                browser.
            </p>
        );
    }
    if (account.status === "signed-in") {
        return (
            <p className="mt-8">
                You&apos;re signed in as {account.email}.{" "}
                <Link href={next} className="text-primary underline-offset-4 hover:underline">
                    Carry on
                </Link>
            </p>
        );
    }
    if (state === "sent") {
        return (
            <div
                className="mt-8 animate-fade-in rounded-lg border border-border bg-card p-5"
                aria-live="polite"
            >
                <p className="font-serif text-xl">Check your email.</p>
                <p className="mt-2 text-muted-foreground">
                    We sent a sign-in link to {email}. Open it on this device, in this browser.
                </p>
                <button
                    type="button"
                    onClick={() => setState("idle")}
                    className="mt-3 rounded text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    Use a different email
                </button>
            </div>
        );
    }

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);
        setState("sending");
        const err = await sendSignInLink(email.trim(), next);
        if (err) {
            setError(`Couldn't send the link: ${err}`);
            setState("idle");
        } else setState("sent");
    }

    return (
        <form onSubmit={submit} className="mt-8 grid gap-3">
            <label htmlFor="email" className="text-sm text-muted-foreground">
                Email
            </label>
            <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "email-error" : undefined}
            />
            {error && (
                <p id="email-error" className="text-sm text-destructive">
                    {error}
                </p>
            )}
            <Button type="submit" disabled={state === "sending"} className="mt-2 w-fit">
                {state === "sending" ? "Sending link…" : "Email me a sign-in link"}
            </Button>
            <p className="mt-4 text-sm text-muted-foreground">
                Progress you&apos;ve made in this browser is added to your account.
            </p>
        </form>
    );
}
