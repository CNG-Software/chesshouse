"use client";

// Sign-in with an emailed 6-digit code, in two steps on one page (the iPhone app's flow): the
// email, then the code. Progress already in this browser is kept and merged into the account.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CODE_LENGTH, sendSignInCode, useAccount, verifySignInCode } from "@/lib/account";

// Only same-site paths, so ?next= can't send people elsewhere. Resolved by the URL parser itself,
// because it reads a backslash or a tab after the first "/" as another "/" ("//evil.com").
export function safeNext(raw: string | null): string {
    if (!raw || !raw.startsWith("/")) return "/";
    try {
        const url = new URL(raw, window.location.origin);
        return url.origin === window.location.origin ? url.pathname + url.search + url.hash : "/";
    } catch {
        return "/";
    }
}

const textButton =
    "min-h-11 rounded text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:min-h-0";

export function SignInForm() {
    const account = useAccount();
    const router = useRouter();
    const [step, setStep] = useState<"email" | "code">("email");
    const [email, setEmail] = useState("");
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState<"sending" | "verifying" | "resending" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [next, setNext] = useState("/");
    const codeRef = useRef<HTMLInputElement>(null);
    // A ref, not state: the 6th digit and a click on "Sign in" can land in the same frame.
    const verifying = useRef(false);

    useEffect(() => {
        setNext(safeNext(new URLSearchParams(window.location.search).get("next")));
    }, []);

    useEffect(() => {
        if (step === "code") codeRef.current?.focus();
    }, [step]);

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

    async function sendCode(e: React.FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);
        setBusy("sending");
        const address = email.trim();
        const err = await sendSignInCode(address);
        setBusy(null);
        if (err) {
            setError(err);
            return;
        }
        setEmail(address);
        setCode("");
        setStep("code");
    }

    async function verify(digits: string) {
        if (verifying.current || busy !== null || digits.length !== CODE_LENGTH) return;
        verifying.current = true;
        setError(null);
        setNotice(null);
        setBusy("verifying");
        const err = await verifySignInCode(email, digits);
        verifying.current = false;
        setBusy(null);
        if (err) {
            setError(err);
            setCode("");
            codeRef.current?.focus();
            return;
        }
        router.replace(next);
    }

    async function resend() {
        setError(null);
        setNotice(null);
        setBusy("resending");
        const err = await sendSignInCode(email);
        setBusy(null);
        if (err) setError(err);
        else {
            setCode("");
            setNotice("A new code is on its way.");
        }
        codeRef.current?.focus();
    }

    function changeEmail() {
        setError(null);
        setNotice(null);
        setCode("");
        setStep("email");
    }

    if (step === "code") {
        return (
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    void verify(code);
                }}
                className="mt-8 grid animate-fade-in gap-3"
            >
                <p id="code-sent" className="text-muted-foreground">
                    We sent a 6-digit code to {email}.
                </p>
                <label htmlFor="code" className="mt-2 text-sm text-muted-foreground">
                    Code
                </label>
                <Input
                    ref={codeRef}
                    id="code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    readOnly={busy !== null}
                    onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH);
                        setCode(digits);
                        if (digits.length === CODE_LENGTH) void verify(digits);
                    }}
                    className="w-40 text-lg tabular-nums max-sm:h-11 md:text-lg"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "code-sent code-error" : "code-sent"}
                />
                <p
                    id="code-error"
                    className="text-sm text-destructive empty:hidden"
                    aria-live="polite"
                >
                    {error}
                </p>
                <Button
                    type="submit"
                    disabled={code.length !== CODE_LENGTH || busy !== null}
                    className="mt-2 w-fit max-sm:h-11"
                >
                    {busy === "verifying" ? "Signing in…" : "Sign in"}
                </Button>
                <p className="text-sm text-muted-foreground empty:hidden" aria-live="polite">
                    {notice}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                    <button
                        type="button"
                        onClick={resend}
                        disabled={busy !== null}
                        className={textButton}
                    >
                        {busy === "resending" ? "Sending code…" : "Send a new code"}
                    </button>
                    <button
                        type="button"
                        onClick={changeEmail}
                        disabled={busy !== null}
                        className={textButton}
                    >
                        Use a different email
                    </button>
                </div>
            </form>
        );
    }

    return (
        <form onSubmit={sendCode} className="mt-8 grid gap-3">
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
                className="max-sm:h-11"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "email-error" : undefined}
            />
            <p
                id="email-error"
                className="text-sm text-destructive empty:hidden"
                aria-live="polite"
            >
                {error}
            </p>
            <Button type="submit" disabled={busy === "sending"} className="mt-2 w-fit max-sm:h-11">
                {busy === "sending" ? "Sending code…" : "Email me a sign-in code"}
            </Button>
            <p className="mt-4 text-sm text-muted-foreground">
                Progress you&apos;ve made in this browser is added to your account.
            </p>
        </form>
    );
}
