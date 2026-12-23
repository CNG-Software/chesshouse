import type { Metadata } from "next";
import { SignInForm } from "@/components/account/sign-in-form";

export const metadata: Metadata = {
    title: "Sign in",
    description: "Sign in to keep your progress on every device.",
    robots: { index: false },
};

export default function SignInPage() {
    return (
        <main className="mx-auto max-w-md px-4 py-20">
            <h1 className="font-display text-5xl leading-tight">Sign in</h1>
            <p className="mt-4 font-serif text-xl leading-relaxed text-foreground/85">
                Keep your progress on every device. We&apos;ll email you a 6-digit code;
                there&apos;s no password.
            </p>
            <SignInForm />
        </main>
    );
}
