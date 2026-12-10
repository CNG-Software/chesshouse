"use client";

// Where the emailed link lands: trade the one-time code for a session, then go back.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { safeNext } from "@/components/account/sign-in-form";
import { completeSignIn } from "@/lib/account";

// A code can be exchanged only once; React's dev double-run of effects must share one attempt.
const attempts = new Map<string, Promise<string | null>>();

export function CompleteSignIn() {
    const router = useRouter();
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        const code = q.get("code");
        const next = safeNext(q.get("next"));
        const linkError = q.get("error_description");
        if (linkError || !code) {
            setError(linkError ?? "This sign-in link is incomplete.");
            return;
        }
        let live = true;
        if (!attempts.has(code)) attempts.set(code, completeSignIn(code));
        void attempts.get(code)!.then((err) => {
            if (!live) return;
            if (err) setError(err);
            else router.replace(next);
        });
        return () => {
            live = false;
        };
    }, [router]);

    if (error) {
        return (
            <div aria-live="polite">
                <h1 className="font-display text-4xl">That link didn&apos;t work</h1>
                <p className="mt-4 text-muted-foreground">
                    {error} Links work once, for an hour, in the browser that asked for them.
                </p>
                <Link
                    href="/sign-in"
                    className="mt-6 inline-block text-primary underline-offset-4 hover:underline"
                >
                    Send a new link
                </Link>
            </div>
        );
    }
    return (
        <p className="font-serif text-2xl text-muted-foreground" aria-live="polite">
            Signing you in…
        </p>
    );
}
