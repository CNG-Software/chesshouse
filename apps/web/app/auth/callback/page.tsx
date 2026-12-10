import type { Metadata } from "next";
import { CompleteSignIn } from "@/components/account/complete-sign-in";

export const metadata: Metadata = { title: "Signing in", robots: { index: false } };

export default function AuthCallbackPage() {
    return (
        <main className="mx-auto max-w-md px-4 py-20">
            <CompleteSignIn />
        </main>
    );
}
